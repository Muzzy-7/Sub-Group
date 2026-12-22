const $=s=>document.querySelector(s), current=location.hash.slice(1)
let win,ids,selected=[],drag
async function send(op,data={}){
 const result=await chrome.runtime.sendMessage({op,win,ids,...data})
 if(result.error)throw Error(result.error)
 return result
}
async function act(op,data){
 try{await send(op,data);await render()}catch(e){$("#info").textContent=e.message}
}
function button(row,title,label,click){
 const b=document.createElement("button")
 b.title=title;b.textContent=label;b.onclick=click;row.append(b);return b
}
async function render(){
 const {nodes,open,selected:sel,links}=await send("view")
 selected=sel
 const here=nodes.find(x=>x.id===current)
 document.title=here?(here.fold?"▸ ":"▾ ")+here.icon+" "+here.name:"SubGroup"
 $("#info").textContent=(here?"Inside "+here.name:"Top level")+" · "+sel.length+" web tabs selected"
 $("section").replaceChildren()
 function draw(parent,depth){
 for(const n of nodes.filter(x=>x.parent===parent)){
 const {id,name}=n,row=document.createElement("div")
 row.style.marginLeft=Math.min(depth*15,100)+"px"
 row.draggable=true;row.ondragstart=e=>{drag=id;e.dataTransfer.setData("text/plain",id)}
 $("section").append(row)
 if(n.url){
 const a=button(row,n.url,(open.includes(id)?"↗ ":"○ ")+name,async()=>{
 if(!open.includes(id))return act("restore",{id})
 const t=await chrome.tabs.update(links[id],{active:true})
 await chrome.windows.update(t.windowId,{focused:true})
 })
 a.className="wide"
 }else{
 row.style.borderColor=n.color
 row.ondragover=e=>{e.preventDefault();row.className="over"}
 row.ondragleave=()=>row.className=""
 row.ondrop=e=>{e.preventDefault();row.className="";if(drag)act("move",{id:drag,parent:id});drag=null}
 button(row,"Fold or unfold",(n.fold?"▸ ":"▾ ")+n.icon+" "+name,()=>act("toggle",{id})).className="wide"
 button(row,"Add selected tabs","+",()=>act("add",{id}))
 button(row,"New child folder","↳",()=>{
 const value=prompt("Subgroup name")?.trim()
 if(value)act("create",{name:value,parent:id,ids:[]})
 })
 button(row,"Restore open levels from saved URLs","↻",()=>act("restore",{id}))
 button(row,"Edit name, icon and color","✎",()=>{
 const label=prompt("Name",name)?.trim()
 if(!label)return
 const icon=prompt("Icon or emoji",n.icon)||n.icon
 const color=prompt("Color in hex",n.color)
 act("edit",{id,name:label,icon,color:/^#[0-9a-f]{6}$/i.test(color)?color:n.color})
 })
 }
 button(row,"Forget entry without closing its tab","×",()=>act("forget",{id}))
 if(!n.fold)draw(id,depth+1)
 }
 }
 draw(null,0)
}
$("form").onsubmit=e=>{
 e.preventDefault()
 const name=$("input").value.trim()
 if(name)act("create",{name,parent:current||null})
 $("input").value=""
}
async function init(){
 win=(await chrome.windows.getCurrent()).id
 const query=new URLSearchParams(location.search).get("ids")
 ids=query?query.split(",").map(Number):(await chrome.tabs.query({windowId:win,highlighted:true})).map(t=>t.id)
 await render()
 window.addEventListener("focus",render)
}
init().catch(e=>$("#info").textContent=e.message)
