const G=chrome.tabGroups,T=chrome.tabs,S=chrome.storage.session
// Native events also fire during reconstruction. Always reconcile the latest
// snapshot after preceding writes instead of replaying stale event payloads.
let queue=Promise.resolve()
function dispatch(m){
 const job=queue.then(()=>sync(m)).then(result=>{paint(m.win).catch(()=>{});return result})
 queue=job.catch(console.error)
 return job
}
chrome.runtime.onMessage.addListener((m,_,reply)=>{
 dispatch(m).then(reply,e=>reply({error:e.message}))
 return true
})
G.onUpdated.addListener(g=>dispatch({win:g.windowId,op:"event"}))

async function sync({win,op,p,c}){
 const key="window"+win
 let nodes=(await S.get(key))[key]||[]
 const groups=await G.query({windowId:win})
 const tabs=await T.query({windowId:win})
 const group=id=>groups.find(g=>g.id===id)
 const members=id=>tabs.filter(t=>t.groupId===id).map(t=>t.id)
 const kids=n=>nodes.filter(x=>x.parent===n.key)
 const tree=n=>[n,...kids(n).flatMap(tree)]
 const fail=message=>{throw Error(message)}
 const L=chrome.storage.local
 const {snapshot,salt=crypto.randomUUID()}=await L.get(["snapshot","salt"])
 // IDs expire on restart. Match folded tabs by salted URL fingerprints.
 async function fingerprint(t){
 const bytes=new TextEncoder().encode(salt+(t.pendingUrl||t.url||""))
 return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))).join(".")
 }
 if(!nodes.length&&snapshot){
 const owner=(await S.get("owner")).owner
 if(owner!=null&&owner!==win&&await chrome.windows.get(owner).catch(()=>null)){
 if(op==="event")return {}
 fail("Use the original linked window.")
 }
 nodes=snapshot
 for(const n of nodes)n.tabs=[]
 for(const n of nodes.filter(x=>x.id!==null)){
 const matches=groups.filter(g=>!g.shared&&g.title===n.title&&g.color===n.color)
 if(matches.length!==1){
 if(op==="event")return {}
 fail("Reopen all saved groups with unique names and colors first.")
 }
 n.id=matches[0].id
 const pool=tabs.filter(t=>t.groupId===n.id)
 const hidden=kids(n).filter(x=>x.id===null).flatMap(tree)
 if(hidden.length){
 const hashes=await Promise.all(pool.map(fingerprint))
 for(const child of hidden)for(const hash of child.hashes){
 const i=hashes.indexOf(hash)
 if(i<0){
 if(op==="event")return {}
 fail("Waiting for folded pages to return. Retry after Chrome restores tabs.")
 }
 child.tabs.push(pool[i].id);hashes[i]=null
 }
 }
 }
 }
 if(!nodes.length&&op==="event")return {}
 async function save(){
 await S.set({[key]:nodes,owner:win})
 }
 async function persist(){
 if(!nodes.length)return L.remove("snapshot")
 const current=await T.query({windowId:win})
 const byId=new Map(current.map(t=>[t.id,t]))
 const copy=structuredClone(nodes)
 for(const x of copy){
 x.hashes=x.id===null?await Promise.all(x.tabs.map(id=>fingerprint(byId.get(id)))):[]
 x.tabs=[]
 }
 await L.set({snapshot:copy,salt})
 }
 function attach(id){
 const g=group(id)
 if(!g||g.shared)fail("Choose two local groups.")
 if(!g.title||groups.filter(x=>x.title===g.title&&x.color===g.color).length!==1)fail("Give each group a unique name first.")
 let n=nodes.find(x=>x.id===id)
 if(!n){
 n={key:crypto.randomUUID(),id,parent:null,tabs:members(id),title:g.title||"",color:g.color,fold:g.collapsed}
 nodes.push(n)
 }
 return n
 }
 if(op==="link"){
 const a=attach(p),b=attach(c)
 if(tree(b).includes(a))fail("A group cannot contain itself or an ancestor.")
 if(b.parent)fail("Child already linked. Unlink first.")
 if(a.fold)fail("Expand the parent first.")
 b.parent=a.key
 }
 // Hidden nodes retain their own membership even though Chrome reports
 // those tabs under the nearest visible ancestor.
 for(const n of nodes){
 if(n.id===null)continue
 const g=group(n.id)
 if(!g||g.shared){
 if(op==="reset")continue
 fail("A linked group disappeared or was shared. Restore and unlink to recover.")
 }
 n.title=g.title||"";n.color=g.color;n.fold=g.collapsed
 const own=members(n.id)
 const reserved=new Set()
 for(const x of kids(n).filter(x=>x.id===null).flatMap(tree).filter(x=>x.id===null)){
 x.tabs=x.tabs.filter(id=>own.includes(id))
 x.tabs.forEach(id=>reserved.add(id))
 }
 n.tabs=own.filter(id=>!reserved.has(id))
 }
 await save()
 async function render(n){
 if(n.id!==null && !(await G.get(n.id).catch(()=>null)))return
 const descendants=tree(n).slice(1)
 if(n.fold&&op!=="reset"){
 for(const x of descendants){
 if(x.id===null)continue
 const ids=tree(x).filter(y=>y===x||y.id===null).flatMap(y=>y.tabs)
 if(ids.length)await T.group({groupId:n.id,tabIds:ids})
 x.id=null
 await save()
 }
 // Chrome may expand the target when tabs are added.
 if(descendants.length&&!(await G.get(n.id)).collapsed)await G.update(n.id,{collapsed:true})
 return
 }
 for(const x of kids(n)){
 if(x.id===null){
 const bundle=tree(x).filter(y=>y.id===null).flatMap(y=>y.tabs)
 if(!bundle.length)continue
 if(!n.tabs.length)fail("Parent needs a direct tab. Add one, then retry.")
 x.id=await T.group({createProperties:{windowId:win},tabIds:bundle})
 await save()
 await G.update(x.id,{title:x.title,color:x.color,collapsed:x.fold})
 }
 await render(x)
 }
 }
 for(const n of nodes.filter(x=>!x.parent))await render(n)
 if(op==="reset"){nodes.length=0;await save()}
 await persist()
 return {nodes}
}





const M=chrome.contextMenus,A=chrome.action
const colors={grey:"#aab1bb",blue:"#71adff",red:"#ff7878",yellow:"#ffd65a",green:"#64db86",pink:"#ff8ed4",purple:"#c18aff",cyan:"#50e5ed",orange:"#ff9644"}
async function paint(win){
 const [t]=await T.query({windowId:win,active:true})
 if(!t)return
 const k="window"+win,ns=(await S.get(k))[k]||[]
 const child=ns.find(x=>x.id===t.groupId),parent=ns.find(x=>x.key===child?.parent)
 const ctx=new OffscreenCanvas(32,32).getContext("2d")
 ctx.fillStyle=colors[parent?.color]||"#8994ac";ctx.fillRect(1,6,30,7)
 ctx.fillStyle=colors[child?.color]||"#8994ac";ctx.fillRect(1,19,30,7)
 await A.setIcon({tabId:t.id,imageData:ctx.getImageData(0,0,32,32)})
 await A.setTitle({tabId:t.id,title:[parent?.title,child?.title].filter(Boolean).join(" → ")||"SubGroup"})
}
async function install(){
 await M.removeAll()
 for(const [id,title] of [["pick","Use this group as parent"],["link","Make this group its child"],["retry","Reconnect saved groups"],["reset","Restore and unlink all"]]){
 const add=contexts=>M.create({id,title,contexts},()=>void chrome.runtime.lastError)
 try{add(["tab","action","page"])}catch{add(["action","page"])}
 }
}
chrome.runtime.onInstalled.addListener(install)
async function reconnect(){
 for(const w of await chrome.windows.getAll({windowTypes:["normal"]}))if(!w.incognito)dispatch({op:"event",win:w.id})
}
chrome.runtime.onStartup.addListener(reconnect)
G.onCreated.addListener(g=>dispatch({op:"event",win:g.windowId}))
T.onActivated.addListener(({windowId})=>paint(windowId).catch(()=>{}))
T.onUpdated.addListener((id,change,t)=>{
 if(change.url||change.groupId!==undefined)dispatch({op:"event",win:t.windowId})
})
M.onClicked.addListener(async(info,t)=>{
 if(!t||t.incognito)return
 const win=t.windowId,op=info.menuItemId,k="parent"+win
 try{
 if(op==="pick"){
 if(t.groupId<0)throw Error("Choose a grouped tab.")
 await S.set({[k]:t.groupId})
 }else{
 await dispatch({win,op,p:(await S.get(k))[k],c:t.groupId})
 }
 await A.setBadgeText({text:op==="pick"?"P":""})
 await paint(win)
 }catch(e){
 await A.setBadgeText({text:"!"})
 await A.setTitle({tabId:t.id,title:e.message})
 }
})

