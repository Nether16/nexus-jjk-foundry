import { MODULE_ID, MODULE_TITLE, SETTING, migrateLegacyConfig, updateLegacyShortcut } from "./config.mjs";
import { SoundboardController } from "./controller.mjs";
import { makeSoundboardApplication } from "./view.mjs";
import { registerAudioAmplification } from "./audio.mjs";

function registerSoundboard() {
  registerAudioAmplification();
  let controller;
  let app;
  let opening;

  function showError(error) {
    console.error(MODULE_TITLE, error);
    ui.notifications.error(error?.message ?? String(error));
  }

  function getSoundboard() {
    if (!controller) controller = new SoundboardController(() => app?.refresh(), showError);
    return app ??= makeSoundboardApplication(controller, showError);
  }

  async function showSoundboard() {
    const app = getSoundboard();
    const detached = foundry.applications.detached;
    let popup = detached.windows.get(app.id)?.window;
    const showInTable = () => app.render({ force: true, window: { detached: false } });

    // The native window can be gone while ApplicationV2 still reports a rendered detached app.
    if (app.window.windowId === app.id && (!popup || popup.closed)) await app.close({ animate: false });
    if (popup?.closed) {
      // Foundry still owns this ID until it finishes closing the old pop-up.
      return showInTable();
    }

    try {
      if (!popup) {
        const { width, height } = app.options.position;
        const position = {
          width, height,
          left: window.screenX + Math.max(0, (window.outerWidth - width) / 2),
          top: window.screenY + Math.max(0, (window.outerHeight - height) / 2)
        };
        popup = await detached.openWindow({ id: app.id, position });
      }
      app.prepareDetachedWindow(popup.document);
      if (!app.rendered || app.element?.ownerDocument !== popup.document) {
        await app.render({ force: true, window: { windowId: app.id } });
        app.refresh();
      }
      if (popup.closed || app.element?.ownerDocument !== popup.document) {
        throw new Error("A janela destacada fechou durante a abertura.");
      }
      popup.focus();
      return app;
    } catch (error) {
      console.warn(`${MODULE_TITLE} | Janela destacada indisponível`, error);
      if (app.window.windowId === app.id) await app.close({ animate: false });
      if (popup && !popup.closed) popup.close();
      return showInTable();
    }
  }

  function open() {
    if (!game.user?.isGM) return Promise.resolve();
    opening ??= showSoundboard().finally(() => { opening = null; });
    return opening;
  }

  function addSidebarButton(element) {
    if (!game.user?.isGM || !element || element.querySelector(`[data-${MODULE_ID}]`)) return;
    const playlistsTab = element.querySelector('nav.tabs [data-tab="playlists"]')?.closest("li");
    if (!playlistsTab) return;
    const item = element.ownerDocument.createElement("li");
    const button = element.ownerDocument.createElement("button");
    button.type = "button";
    button.className = "ui-control plain icon fa-solid fa-sliders";
    button.setAttribute(`data-${MODULE_ID}`, "");
    button.setAttribute("aria-label", MODULE_TITLE);
    button.dataset.tooltip = MODULE_TITLE;
    button.addEventListener("click", () => { void open().catch(showError); });
    item.append(button);
    playlistsTab.after(item);
  }

  game.settings.register(MODULE_ID, SETTING, {
    scope: "world", config: false, type: Object, default: {},
    onChange: () => controller?.reloadConfig()
  });

  Hooks.on("renderSidebar", (_app, element) => addSidebarButton(element));
  Hooks.once("ready", () => {
    if (!game.user.isGM) return;
    getSoundboard().bindKeys(window);
    const api = { open: () => open().catch(showError) };
    game.modules.get(MODULE_ID).api = api;
    game.galactSoundboard = api;
    game.nexusSoundboard = api;
    addSidebarButton(ui.sidebar?.element);
    if (!game.users.activeGM || game.users.activeGM.isSelf) {
      void migrateLegacyConfig().catch(showError);
      void updateLegacyShortcut().catch(showError);
    }
  });
  Hooks.on("canvasReady", () => controller?.sceneChanged());
  Hooks.on("updateScene", (_scene, changes) => { if (Object.hasOwn(changes, "active")) controller?.sceneChanged(); });
}

Hooks.once("init", registerSoundboard);
