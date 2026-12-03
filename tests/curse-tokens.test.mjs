import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import test,{beforeEach} from 'node:test';
import {canConfigureCurseTokens,configureCurseTokens,saveCurseTokenMode} from '../module/curse-tokens.mjs';

const nativeRoot=process.env.FOUNDRY_APP_PATH||(process.env.LOCALAPPDATA&&path.join(process.env.LOCALAPPDATA,'Programs/Foundry Virtual Tabletop/resources/app'));
let core;
if(nativeRoot&&fs.existsSync(path.join(nativeRoot,'common/server.mjs'))){
 const hooks=registerHooks({resolve(s,c,next){if(s.startsWith('@common/'))s=pathToFileURL(path.join(nativeRoot,'common',s.slice(8))).href;return next(s,c);}});
 try{core=await import(pathToFileURL(path.join(nativeRoot,'common/server.mjs')));}finally{hooks.deregister();}
}
class Replacement{constructor(value){this.value=value;}static get(value){return value.value;}}
const ForcedReplacement=core?.data.operators.ForcedReplacement??Replacement;
class Tokens extends Map{get contents(){return [...this.values()];}}
let state;
beforeEach(()=>{
 state={writes:[],tokenWrites:[],notifications:[],dialogs:[],selection:null};
 globalThis.game={user:{id:'gm',isGM:true}};
 globalThis.foundry={data:{operators:{ForcedReplacement}},applications:{api:{DialogV2:{async input(options){state.dialogs.push(options);return typeof state.selection==='function'?state.selection(options):state.selection;}}}}};
 globalThis.ui={notifications:{info:m=>state.notifications.push(m),warn:m=>state.notifications.push(m),error:m=>state.notifications.push(m)}};
 globalThis.canvas={ready:true,scene:{id:'scene',tokens:new Tokens(),async updateEmbeddedDocuments(type,updates){
   assert.equal(type,'Token');state.tokenWrites.push(updates);
   return updates.map(update=>{const token=this.tokens.get(update._id);token.actorLink=update.actorLink;token.delta=ForcedReplacement.get(update.delta);return token;});
 }}};
});
function actor(extra={}){return {id:'curse',name:'Maldição <teste>',type:'curse',isToken:false,isOwner:true,prototypeToken:{actorLink:true,texture:{src:'curse.webp'}},system:{hp:{value:100,max:100},ea:{value:60,max:60}},canUserModify:()=>true,async update(changes){state.writes.push(changes);this.prototypeToken.actorLink=changes['prototypeToken.actorLink'];return this;},...extra};}
function token(id,actorId='curse',actorLink=true){const value={id,actorId,actorLink,delta:{system:{hp:{value:13}}},canUserModify:()=>true};canvas.scene.tokens.set(id,value);return value;}

for(const extra of [{type:'character'},{isToken:true},{pack:'pack'},{compendium:{}},{isOwner:false},{canUserModify:()=>false}]){
 test(`configuração restrita à ficha base editável de Maldição: ${JSON.stringify(extra)}`,async()=>{
  const current=actor(extra);assert.equal(canConfigureCurseTokens(current),false);await assert.rejects(saveCurseTokenMode(current,{independent:true}));assert.deepEqual(state.writes,[]);
 });
}
test('jogador não abre nem altera o modo de cópias',async()=>{game.user.isGM=false;const current=actor();await configureCurseTokens({actor:current,isEditable:true,rendered:true});assert.deepEqual(state.dialogs,[]);await assert.rejects(saveCurseTokenMode(current,{independent:true}));assert.deepEqual(state.writes,[]);});
test('modo independente muda só o protótipo e conserva recursos e arte',async()=>{const current=actor();const data=structuredClone(current.system);const existing=token('old');const result=await saveCurseTokenMode(current,{independent:true});assert.equal(result.independent,true);assert.deepEqual(state.writes,[{'prototypeToken.actorLink':false}]);assert.deepEqual(current.system,data);assert.equal(current.prototypeToken.texture.src,'curse.webp');assert.equal(existing.actorLink,true);assert.deepEqual(state.tokenWrites,[]);});
test('aplicar à cena separa somente tokens vinculados dessa base e limpa dados latentes',async()=>{const current=actor();const first=token('first'),second=token('second'),independent=token('separate','curse',false),other=token('other','another');const previous=structuredClone({delta:independent.delta});const result=await saveCurseTokenMode(current,{independent:true,applyToScene:true,scene:canvas.scene});assert.equal(result.converted,2);assert.equal(result.sceneError,null);assert.deepEqual(state.tokenWrites[0].map(t=>t._id),['first','second']);assert.equal(first.actorLink,false);assert.equal(second.actorLink,false);assert.deepEqual(first.delta,{});assert.deepEqual(independent.delta,previous.delta);assert.equal(other.actorLink,true);assert.deepEqual(current.system.hp,{value:100,max:100});});
test('desativar altera apenas os próximos tokens sem religar cópias existentes',async()=>{const current=actor({prototypeToken:{actorLink:false}});const placed=token('copy','curse',false);const result=await saveCurseTokenMode(current,{independent:false,applyToScene:true,scene:canvas.scene});assert.equal(result.independent,false);assert.equal(current.prototypeToken.actorLink,true);assert.equal(placed.actorLink,false);assert.deepEqual(placed.delta,{system:{hp:{value:13}}});assert.deepEqual(state.tokenWrites,[]);});
test('é possível separar tokens existentes quando o protótipo já é independente',async()=>{const current=actor({prototypeToken:{actorLink:false}});token('old');const result=await saveCurseTokenMode(current,{independent:true,applyToScene:true,scene:canvas.scene});assert.equal(result.converted,1);assert.deepEqual(state.writes,[]);});
test('cena trocada e permissão inválida não provocam gravação',async()=>{const current=actor();await assert.rejects(saveCurseTokenMode(current,{independent:true,applyToScene:true,scene:{tokens:new Tokens()}}));token('denied').canUserModify=()=>false;await assert.rejects(saveCurseTokenMode(current,{independent:true,applyToScene:true,scene:canvas.scene}));assert.deepEqual(state.writes,[]);assert.deepEqual(state.tokenWrites,[]);});
test('falha no protótipo não converte tokens',async()=>{const current=actor({update:async()=>null});token('old');await assert.rejects(saveCurseTokenMode(current,{independent:true,applyToScene:true,scene:canvas.scene}));assert.equal(canvas.scene.tokens.get('old').actorLink,true);assert.deepEqual(state.tokenWrites,[]);});
test('falha da cena é informada sem religar uma cópia já separada',async()=>{const current=actor();const placed=token('old');canvas.scene.updateEmbeddedDocuments=async()=>{placed.actorLink=false;throw new Error('Falha da cena');};const result=await saveCurseTokenMode(current,{independent:true,applyToScene:true,scene:canvas.scene});assert.equal(current.prototypeToken.actorLink,false);assert.equal(placed.actorLink,false);assert.equal(result.converted,1);assert.match(result.sceneError.message,/Falha/);assert.equal(state.writes.length,1);});
test('token que mudou de ator enquanto salva não é convertido',async()=>{const placed=token('old');const current=actor();current.update=async()=>{current.prototypeToken.actorLink=false;placed.actorId='another';return current;};const result=await saveCurseTokenMode(current,{independent:true,applyToScene:true,scene:canvas.scene});assert.equal(result.converted,0);assert.equal(placed.actorLink,true);assert.deepEqual(state.tokenWrites,[]);});
test('cancelar e fechar a ficha durante o modal não alteram dados',async()=>{const current=actor();const sheet={actor:current,isEditable:true,rendered:true};await configureCurseTokens(sheet);assert.equal(state.dialogs.length,1);assert.match(state.dialogs[0].content,/Maldição &lt;teste&gt;/);assert.deepEqual(state.writes,[]);state.selection=()=>{sheet.rendered=false;return{independent:true};};await configureCurseTokens(sheet);assert.deepEqual(state.writes,[]);});
test('modal salva booleanos e não abre duplicado enquanto aguarda decisão',async()=>{const current=actor();const sheet={actor:current,isEditable:true,rendered:true};let finish;state.selection=()=>new Promise(resolve=>{finish=resolve;});const pending=configureCurseTokens(sheet);await configureCurseTokens(sheet);assert.equal(state.dialogs.length,1);finish({independent:true,applyToScene:false});assert.equal((await pending).independent,true);assert.equal(current.prototypeToken.actorLink,false);});

test('Foundry 14 nativo: fichas sintéticas mantêm HP e EA separados e herdam a base',{skip:!core},()=>{
 const original=globalThis.getDocumentClass;
 class ActorData{static hierarchy={items:{},effects:{}};constructor(data,{parent}={}){this.data=structuredClone(data);this.parent=parent;}toObject(){return structuredClone(this.data);}}
 globalThis.getDocumentClass=()=>ActorData;
 try{
  const base=new ActorData({_id:'Actor00000000001',type:'curse',name:'Maldição',system:{hp:{value:100,max:100},ea:{value:60,max:60},attributes:{jujutsu:3}},items:[{_id:'Movement00000001',name:'Golpe'}],effects:[]});
  const aData={system:{}},bData={system:{}};
  const a={parent:{isLinked:false},toObject:()=>structuredClone(aData)},b={parent:{isLinked:false},toObject:()=>structuredClone(bData)};
  const apply=delta=>core.documents.BaseActorDelta.applyDelta(delta,base).data;
  assert.equal(apply(a).system.hp.value,100);assert.equal(apply(b).system.hp.value,100);
  aData.system={hp:{value:35},ea:{value:10}};
  assert.equal(apply(a).system.hp.value,35);assert.equal(apply(b).system.hp.value,100);assert.equal(base.data.system.hp.value,100);
  assert.equal(apply(a).system.ea.value,10);assert.equal(apply(b).system.ea.value,60);
  base.data.system.attributes.jujutsu=6;base.data.system.hp.max=150;
  assert.equal(apply(a).system.attributes.jujutsu,6);assert.equal(apply(b).system.attributes.jujutsu,6);assert.equal(apply(a).system.hp.max,150);assert.equal(apply(a).system.hp.value,35);
  assert.equal(core.documents.BaseActorDelta.applyDelta({parent:{isLinked:true}},base),base);
 }finally{if(original===undefined)delete globalThis.getDocumentClass;else globalThis.getDocumentClass=original;}
});

test('Foundry 14 nativo: conversão usa substituição limpa do ActorDelta',{skip:!core},()=>{
 const before={foundry:globalThis.foundry,CONFIG:globalThis.CONFIG,CONST:globalThis.CONST,game:globalThis.game,getDocumentClass:globalThis.getDocumentClass};
 try{
  globalThis.foundry=core;globalThis.CONFIG={Token:{movement:{actions:{}}},Actor:{dataModels:{}},Item:{dataModels:{}},ActiveEffect:{}};globalThis.CONST=core.CONST;
  globalThis.game={actors:new Map(),system:{grid:{type:1,size:100,distance:1,units:'m'}},user:{id:'gm',isGM:true},settings:{get:()=>null}};globalThis.getDocumentClass=name=>core.documents[`Base${name}`];
  const placed=new core.documents.BaseToken({_id:'Token00000000001',actorId:'Actor00000000001',actorLink:true,name:'Maldição',delta:{system:{hp:{value:1}}}});
  placed.updateSource({actorLink:false,delta:new core.data.operators.ForcedReplacement({})});
  assert.equal(placed.actorLink,false);assert.deepEqual(placed.toObject().delta.system,{});
 }finally{for(const[key,value]of Object.entries(before)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}}
});

test('controle da ficha abre configuração somente para a base da Maldição',async()=>{
 class Application{constructor({document}){this.actor=document;this.rendered=true;this.isEditable=true;}_getHeaderControls(){return [];}}
 foundry.applications.sheets={ActorSheetV2:Application};
 foundry.applications.api.ApplicationV2=Application;
 foundry.applications.api.HandlebarsApplicationMixin=Base=>class extends Base{};
 const {NexusActorSheet}=await import('../module/sheets/nexus-actor-sheet.mjs?curse-config-header');
 const current=actor();const sheet=new NexusActorSheet({document:current});
 assert.equal(sheet._getHeaderControls().find(control=>control.action==='configureCurse').visible,true);
 await NexusActorSheet.DEFAULT_OPTIONS.actions.configureCurse.call(sheet);
 assert.equal(state.dialogs.length,1);
 current.isToken=true;
 assert.equal(sheet._getHeaderControls().find(control=>control.action==='configureCurse').visible,false);
 await NexusActorSheet.DEFAULT_OPTIONS.actions.configureCurse.call(sheet);
 assert.equal(state.dialogs.length,1);
 current.isToken=false;sheet.isEditable=false;
 assert.equal(sheet._getHeaderControls().find(control=>control.action==='configureCurse').visible,false);
});

test('cancelamento explícito e respostas inválidas do diálogo não mudam o protótipo',async()=>{
 const current=actor();const sheet={actor:current,isEditable:true,rendered:true};
 for(const answer of [false,'cancel',{},null]){state.selection=answer;await configureCurseTokens(sheet);}
 assert.deepEqual(state.writes,[]);
});
