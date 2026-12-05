const Messages = {
 open(){
  if(!BL.user())return BL.openAuth("login");
  BL.openModal(`<span class="eyebrow">FALA CONNOSCO</span><h2>Envia uma mensagem.</h2><p>A nossa equipa está disponível para esclarecer as tuas dúvidas.</p><form id="messageForm" class="form-stack"><div class="form-field"><label>Assunto</label><input name="subject" required placeholder="Sobre o que queres falar?"></div><div class="form-field"><label>Mensagem</label><textarea name="body" required placeholder="Escreve a tua mensagem..."></textarea></div><button class="btn btn-gold">Enviar mensagem</button></form>`);
  document.getElementById("messageForm").onsubmit=e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target));BL.api("/api/messages",{method:"POST",body:JSON.stringify(d)}).then(()=>BL.loadState()).then(()=>{BL.closeModal();BL.toast("Mensagem enviada com sucesso.");}).catch(error=>BL.toast(error.message,"error"));};
 },
 contact(){
  const s=BL.state.settings;
  BL.openModal(`<span class="eyebrow">ESTAMOS À TUA DISPOSIÇÃO</span><h2>Contacta a BarbeariaLux.</h2><p>Escolhe o canal que preferes para falar connosco.</p><div class="contact-list"><div><b>Telefone</b><span>${BL.escape(s.phone)}</span></div><div><b>WhatsApp</b><span>${BL.escape(s.whatsapp)}</span></div><div><b>Email</b><span>${BL.escape(s.email)}</span></div><div><b>Morada</b><span>${BL.escape(s.address)}</span></div><div><b>Horário</b><span>${BL.escape(s.hours)}</span></div>${s.instagram?`<div><b>Instagram</b><span>${BL.escape(s.instagram)}</span></div>`:""}${s.facebook?`<div><b>Facebook</b><span>${BL.escape(s.facebook)}</span></div>`:""}</div><button class="btn btn-gold" data-modal-message>Enviar mensagem à equipa</button>`);
  document.querySelector("[data-modal-message]").onclick=()=>this.open();
 }
};