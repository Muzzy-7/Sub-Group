const assert=require("node:assert/strict")
const groups=[1,2,3].map(id=>({id,title:"G"+id,color:"blue",collapsed:false}))
const tabs=groups.map(g=>({id:g.id+10,groupId:g.id}))
const data={}
let listener,next=4
global.chrome={runtime:{onMessage:{addListener(fn){listener=fn}}},storage:{session:{get:async()=>structuredClone(data),set:async d=>Object.assign(data,structuredClone(d))}},tabGroups:{
 onUpdated:{addListener(){}},query:async()=>structuredClone(groups),get:async id=>groups.find(g=>g.id===id),
 update:async(id,o)=>Object.assign(groups.find(g=>g.id===id),o)
},tabs:{query:async()=>structuredClone(tabs),group:async({groupId,tabIds})=>{
 if(!groupId){groupId=next++;groups.push({id:groupId})}
 for(const t of tabs)if(tabIds.includes(t.id))t.groupId=groupId
 for(const g of [...groups])if(!tabs.some(t=>t.groupId===g.id))groups.splice(groups.indexOf(g),1)
 return groupId
}}}
const disk={}
const event={addListener(){}}
chrome.storage.local={get:async()=>structuredClone(disk),set:async d=>Object.assign(disk,structuredClone(d)),remove:async k=>delete disk[k]}
chrome.contextMenus={onClicked:event}
chrome.runtime.onInstalled=chrome.runtime.onStartup=chrome.tabGroups.onCreated=chrome.tabs.onActivated=chrome.tabs.onUpdated=event
tabs.forEach(t=>t.url="https://example.com/"+t.id)
require("./worker.js")
const run=(op,p,c)=>new Promise(resolve=>listener({op,p,c,win:1},null,resolve))
async function fold(title,value){
 groups.find(g=>g.title===title).collapsed=value
 assert.ok((await run("event")).nodes)
}
;(async()=>{
 await run("link",1,2);await run("link",2,3)
 assert.match((await run("link",3,1)).error,/ancestor/)
 await fold("G2",true);await fold("G1",true)
 assert.equal(groups.length,1)
for(const key of Object.keys(data))delete data[key]
groups[0].id=77
tabs.forEach(t=>{t.id+=100;t.groupId=77})
 await fold("G1",false)
 assert.equal(groups.length,2)
 assert.equal(groups[1].collapsed,true)
 await fold("G2",false)
 assert.equal(groups.length,3)
 await fold("G1",true);await run("reset")
 assert.deepEqual(tabs.map(t=>groups.find(g=>g.id===t.groupId).title),["G1","G2","G3"])
 console.log("PASS")
})()

