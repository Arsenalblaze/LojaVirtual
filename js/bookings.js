const Bookings = {
 open(preselect){
  if(!BL.user())return BL.openAuth("login");
  const active=BL.state.cuts.filter(c=>c.active);
  BL.openModal(`<span class="eyebrow">RESERVA O TEU LUGAR</span><h2>Faz a tua marcação.</h2><p>Seleciona um ou mais serviços. O valor total será calculado automaticamente.</p><form id="bookingForm" class="form-stack"><div class="form-field"><label>Escolhe os cortes</label><div class="service-checks">${active.map(c=>`<label class="service-check"><input type="checkbox" name="cuts" value="${c.id}" ${preselect===c.id?"checked":""}><span><b>${BL.escape(c.name)}</b><small>${BL.money(c.price)}</small></span></label>`).join("")}</div></div><div class="form-grid"><div class="form-field"><label>Data pretendida</label><input name="date" type="date" min="${new Date().toLocaleDateString("en-CA")}" value="${new Date().toLocaleDateString("en-CA")}" required></div><div class="form-field"><label>Observação (opcional)</label><input name="note" placeholder="Alguma preferência?"></div></div><div class="booking-total">Total estimado <strong id="bookingTotal">0 Kz</strong></div><button class="btn btn-gold">Confirmar marcação</button></form>`);
  const form=document.getElementById("bookingForm");
  const update=()=>{const ids=[...form.querySelectorAll('[name="cuts"]:checked')].map(x=>x.value);const total=active.filter(c=>ids.includes(c.id)).reduce((s,c)=>s+Number(c.price),0);document.getElementById("bookingTotal").textContent=BL.money(total);};
  form.addEventListener("change",update);update();
  form.onsubmit=e=>{e.preventDefault();const d=new FormData(form),ids=d.getAll("cuts");if(!ids.length)return BL.toast("Seleciona pelo menos um corte.","error");this.create(ids,d.get("date"),d.get("note"));};
 },
 async create(ids,date,note){
  try{
   const booking=await BL.api("/api/bookings",{method:"POST",body:JSON.stringify({serviceIds:ids,date,note})});
   await BL.loadState();BL.closeModal();BL.toast(`Marcação confirmada! O teu número é ${booking.number}.`);BL.page("account");BL.renderAccountTab("bookings");
  }catch(error){BL.toast(error.message,"error");}
 }
};