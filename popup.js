const el=id=>document.getElementById(id)
async function refresh(op){
 const win=(await chrome.windows.getCurrent()).id
 const {error,nodes=[]}=await chrome.runtime.sendMessage({op,win,p:+el("parent").value,c:+el("child").value})
 el("msg").textContent=error||""
 if(error)return
 const groups=(await chrome.tabGroups.query({windowId:win})).filter(g=>!g.shared)
 for(const id of ["parent","child"]){
 const select=el(id)
 select.replaceChildren()
 for(const g of groups)select.add(new Option((g.title||"Untitled")+" · "+g.color+" #"+g.id,g.id))
 }
 el("child").selectedIndex=groups.length>1?1:-1
 el("link").disabled=groups.length<2
 const list=document.querySelector("section")
 list.replaceChildren()
 function draw(parent,depth){
 for(const n of nodes.filter(n=>n.parent===parent)){
 const row=document.createElement("div")
 row.style.paddingLeft=depth*14+"px"
 row.textContent=(n.fold?"▸ ":"▾ ")+(n.title||n.color)+" · "+n.tabs.length
 list.append(row);draw(n.key,depth+1)
 }
 }
 draw(null,0)
}
for(const op of ["link","reset"])el(op).onclick=()=>refresh(op)
refresh("view")
