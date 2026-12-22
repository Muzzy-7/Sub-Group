const G=chrome.tabGroups,T=chrome.tabs,S=chrome.storage.session
// Native events also fire during reconstruction. Always reconcile the latest
// snapshot after preceding writes instead of replaying stale event payloads.
let queue=Promise.resolve()
function dispatch(m){
 const job=queue.then(()=>sync(m))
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
 const nodes=(await S.get(key))[key]||[]
 if(!nodes.length&&op==="event")return {}
 const save=()=>S.set({[key]:nodes})
 const groups=await G.query({windowId:win})
 const tabs=await T.query({windowId:win})
 const group=id=>groups.find(g=>g.id===id)
 const members=id=>tabs.filter(t=>t.groupId===id).map(t=>t.id)
 const kids=n=>nodes.filter(x=>x.parent===n.key)
 const tree=n=>[n,...kids(n).flatMap(tree)]
 const fail=message=>{throw Error(message)}
 function attach(id){
 const g=group(id)
 if(!g||g.shared)fail("Choose two local groups.")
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
 return {nodes}
}



