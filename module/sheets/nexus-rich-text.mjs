/** Save Nexus rich text after typing pauses, using the native editor lifecycle. */
export function registerRichTextAutosave() {
  Hooks.on("createProseMirrorEditor", (_uuid, plugins) => {
    plugins.nexusAutosave = new foundry.prosemirror.Plugin({
      view(view) {
        const editor = view.dom.closest("prose-mirror[data-nexus-editor]");
        if (!editor) return {};

        let timer;
        const controller = new AbortController();
        const save = () => {
          clearTimeout(timer);
          timer = undefined;
          if (editor.isConnected && !editor.disabled) editor.save();
        };
        if (editor.hasAttribute("data-ui-content")) {
          editor.addEventListener("focusout", event => {
            if (!event.relatedTarget || !editor.contains(event.relatedTarget)) save();
          }, { signal: controller.signal });
          // No modo de código HTML, digitar não altera o documento do ProseMirror.
          editor.addEventListener("input", event => {
            if (!event.target.matches?.(".source-editor")) return;
            clearTimeout(timer);
            timer = setTimeout(save, 300);
          }, { signal: controller.signal });
        }
        return {
          update(view, previousState) {
            if (view.state.doc.eq(previousState.doc)) return;

            clearTimeout(timer);
            timer = setTimeout(save, 300);
          },
          destroy() {
            clearTimeout(timer);
            controller.abort();
          }
        };
      }
    });
  });
}
