const T=chrome.tabs,S=chrome.storage.session,L=chrome.storage.local
const page=chrome.runtime.getURL("index.html")
const marker=t=> (t.pendingUrl||t.url||"").startsWith(page+"#")
let queue=Promise.resolve()
// Serialize changes from multiple marker pages and the toolbar.
function run(m){
 const job=queue.then(()=>handle(m))
 queue=job.catch(console.error)
 return job
}
chrome.runtime.onMessage.addListener((m,_,reply)=>{
 run(m).then(reply,e=>reply({error:e.message}))
 return true
})
chrome.runtime.onInstalled.addListener(()=>{
 const add=context=>chrome.contextMenus.create({id:context,title:"Organize in SubGroup",contexts:[context]},()=>void chrome.runtime.lastError)
 add("tab");add("page")
})
chrome.contextMenus.onClicked.addListener(async(_,t)=>{
 const ids=t.highlighted?(await T.query({windowId:t.windowId,highlighted:true})).map(x=>x.id):[t.id]
 await T.create({windowId:t.windowId,url:page+"?ids="+ids.join(",")})
})
chrome.commands.onCommand.addListener(async cmd=>{
 if(cmd!=="toggle")return
 const [t]=await T.query({active:true,lastFocusedWindow:true})
 const {links={}}=await S.get("links")
 const id=Object.keys(links).find(k=>links[k]===t.id)
 if(id)run({op:"toggle",id,win:t.windowId})
})
async function handle({op,id,win,ids=[],parent=null,name,color,icon,source}){
 const {nodes=[]}=await L.get("nodes"),{links={}}=await S.get("links")
 const tabs=await T.query({})
 const live=n=>tabs.find(t=>t.id===links[n.id])
 const find=k=>nodes.find(n=>n.id===k)
 const children=k=>nodes.filter(n=>n.parent===k)
 function tree(n){return [n,...children(n.id).flatMap(tree)]}
 function root(n){while(n.parent)n=find(n.parent);return n}
 const save=async()=>{await L.set({nodes});await S.set({links})}
 // Marker URLs survive Chrome session restore, numeric tab IDs do not.
 for(const t of tabs)if(marker(t)){
 const k=(t.pendingUrl||t.url).split("#")[1]
 if(find(k)&&!live(find(k)))links[k]=t.id
 }
 for(const n of nodes){
 const t=live(n)
 if(n.url&&t&&/^https?:/.test(t.url)){n.url=t.url;n.name=t.title||t.url}
 }
 const selected=tabs.filter(t=>ids.includes(t.id)&&t.windowId===win&&!t.pinned&&!t.incognito&&!marker(t)&&/^https?:/.test(t.url))
 if(op==="view"){
 await save()
 return {nodes,links,selected:selected.map(t=>({id:t.id,name:t.title})),open:nodes.filter(live).map(n=>n.id)}
 }
 let n=find(id)
 if(op==="edit")Object.assign(n,{name,color,icon})
 if(op==="move"){
 const dest=find(parent)
 if(!dest||dest.url||tree(n).includes(dest))throw Error("Choose a different destination.")
 n.parent=parent
 }
 if(op==="create"){
 n={id:crypto.randomUUID(),parent,name,color:"#5265cf",icon:"📁"}
 nodes.push(n)
 const group=selected.find(t=>t.groupId>=0)?.groupId
 if(!parent&&group!=null){
 const g=await chrome.tabGroups.get(group)
 n.label=g.title||"Studies";n.tint=g.color
 await S.set({[n.id]:group})
 }
 }
 if(op==="add"||op==="create"){
 for(const t of selected){
 let entry=nodes.find(x=>x.url&&live(x)===t)
 if(entry)entry.parent=n.id
 else{
 entry={id:crypto.randomUUID(),parent:n.id,name:t.title,url:t.url}
 nodes.push(entry);links[entry.id]=t.id
 }
 }
 }
 if(op==="toggle")n.fold=!n.fold
 if(op==="forget"){
 if(children(id).length)throw Error("Move or remove contents first.")
 nodes.splice(nodes.indexOf(n),1)
 delete links[id];await save();return {}
 }
 await save()
 if(op==="edit")return {}
 const top=root(n)
 const home=live(top)?.windowId??win
 let group=live(top)?.groupId??(await S.get(top.id))[top.id]
 if(!tabs.some(t=>t.windowId===home&&t.groupId===group))group=-1
 const visible=[],hidden=[]
 function visit(x,hide){
 if(hide)hidden.push(x)
 else visible.push(x)
 for(const c of children(x.id))visit(c,hide||x.fold)
 }
 visit(top,false)
 // Move live pages intact. Never close a user tab to simulate folding.
 if(op==="toggle"&&n.fold&&live(n))await T.update(links[id],{active:true})
 let parking
 for(const x of hidden){
 const t=live(x)
 if(!t||t.windowId!==home||t.pinned)continue
 if(!parking)parking=(await chrome.windows.create({tabId:t.id,focused:false,state:"minimized"})).id
 else await T.move(t.id,{windowId:parking,index:-1})
 }
 for(const x of visible){
 let t=live(x)
 if(!t){
 if(x.url&&op!=="restore")continue
 t=await T.create({windowId:home,active:false,url:x.url||page+"#"+x.id})
 links[x.id]=t.id;await S.set({links})
 }
 if(t.pinned)continue
 if(t.windowId!==home)await T.move(t.id,{windowId:home,index:-1})
 if(group==null||group<0){
 group=await T.group({tabIds:t.id})
 await S.set({[top.id]:group})
 await chrome.tabGroups.update(group,{title:top.label||"Studies",color:top.tint||"blue"})
 }else await T.group({groupId:group,tabIds:t.id})
 // Append in tree order, preserving unmanaged tabs in the same group.
 const members=await T.query({groupId:group})
 const last=members.at(-1)
 if(last.id!==t.id)await T.move(t.id,{index:last.index})
 }
 return {}
}
