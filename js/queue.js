const Queue = {
 async render(){
  const date=new Date().toLocaleDateString("en-CA"),list=document.getElementById("queueList");
  list.innerHTML='<div class="admin-empty">A carregar a lista...</div>';
  try{
   const rows=await BL.api(`/api/queue?date=${encodeURIComponent(date)}`);
   document.getElementById("queueCount").textContent=rows.length;
   list.innerHTML=rows.length?rows.map(b=>`<div class="queue-row"><div class="queue-number">${String(b.number).padStart(2,"0")}</div><div><div class="queue-name">${BL.escape(b.userName)}</div><div class="queue-detail">${BL.escape(b.items.map(i=>i.name).join(" + "))}</div></div><span class="status ${b.status==="Em atendimento"?"atendimento":b.status==="Concluída"?"concluída":""}">${BL.escape(b.status)}</span></div>`).join(""):'<div class="admin-empty">Ainda não existem marcações para hoje. Sê o primeiro a marcar!</div>';
  }catch(error){list.innerHTML=`<div class="admin-empty">${BL.escape(error.message)}</div>`;}
 }
};