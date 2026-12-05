const BL = {
  state: null,
  session: null,
  async api(path, options={}, retried=false) {
    const headers={...(options.headers||{})};
    if(options.body)headers["Content-Type"]="application/json";
    if(this.session?.access_token)headers.Authorization=`Bearer ${this.session.access_token}`;
    const response=await fetch(path,{...options,headers});
    if(response.status===401&&this.session?.refresh_token&&!retried){
      const refreshed=await fetch("/api/auth/refresh",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({refreshToken:this.session.refresh_token})});
      if(refreshed.ok){this.setSession((await refreshed.json()).session);return this.api(path,options,true);}
      this.session=null;sessionStorage.removeItem("barbearialux_session");
    }
    const data=response.status===204?null:await response.json().catch(()=>({error:"Resposta inválida do servidor."}));
    if(!response.ok)throw new Error(data?.error||"Não foi possível concluir a operação.");
    return data;
  },
  setSession(session) {
    this.session=session;
    if(session)sessionStorage.setItem("barbearialux_session",JSON.stringify(session));
    else sessionStorage.removeItem("barbearialux_session");
  },
  async loadState() {
    this.state=await this.api("/api/bootstrap");
    if(this.state.currentUser){
      const user=this.user();
      document.getElementById("headerActions").innerHTML=this.isAdmin()
        ?`<button class="btn btn-ghost" data-page="account">Minha conta</button><button class="btn btn-gold" data-page="admin">Painel admin</button>`
        :`<button class="btn btn-gold" data-page="account">Olá, ${this.escape(user.name.split(" ")[0])} ▾</button>`;
    }else{
      document.getElementById("headerActions").innerHTML='<button class="btn btn-ghost" data-action="login">Entrar</button><button class="btn btn-gold" data-action="register">Criar conta</button>';
    }
    this.renderHome();
    return this.state;
  },
  async load() {
    try {
      localStorage.removeItem("barbearialux_v1");
      this.session=JSON.parse(sessionStorage.getItem("barbearialux_session")||"null");
      await this.loadState();
      document.getElementById("appLoading")?.remove();
    } catch(error) {
      const message=document.getElementById("appLoadingMessage");
      if(message)message.textContent=error.message;
      const retry=document.getElementById("appLoadingRetry");
      if(retry)retry.classList.remove("hidden");
    }
  },
  id(prefix="id") { return prefix+"-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,7); },
  money(n) { return Number(n||0).toLocaleString("pt-AO")+" Kz"; },
  escape(s="") { return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); },
  user() { return this.state.currentUser ? this.state.users.find(u=>u.id===this.state.currentUser) : null; },
  isAdmin() { return ["admin","super_admin"].includes(this.user()?.role); },
  toast(message,type="") { const el=document.createElement("div");el.className="toast "+type;el.textContent=message;document.getElementById("toastContainer").append(el);setTimeout(()=>el.remove(),3400); },
  page(name) {
    if (name==="admin" && !this.isAdmin()) return this.toast("Acesso reservado à administração.","error");
    if (name==="account" && !this.user()) return this.openAuth("login");
    document.querySelectorAll(".page").forEach(p=>p.classList.remove("active"));
    document.getElementById("page-"+name)?.classList.add("active");
    document.querySelectorAll(".nav-link").forEach(a=>a.classList.toggle("active",a.dataset.page===name));
    document.getElementById("mainNav").classList.remove("open");
    window.scrollTo({top:0,behavior:"smooth"});
    if(name==="home") this.renderHome();
    if(name==="cuts") this.renderCuts();
    if(name==="queue") this.renderQueue();
    if(name==="faq") this.renderFaqs();
    if(name==="account") this.renderAccount();
    if(name==="admin") this.renderAdmin("dashboard");
  },
  openModal(html) { document.getElementById("modalContent").innerHTML=html;document.getElementById("modalBackdrop").classList.add("show"); },
  closeModal() { document.getElementById("modalBackdrop").classList.remove("show"); },
  openAuth(mode="login") { Auth.open(mode); },
  renderCutCard(c) {
    return `<article class="cut-card"><div class="cut-photo"><img src="${this.escape(c.image)}" alt="${this.escape(c.name)}" onerror="this.src='https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=900&q=80'">${c.featured?'<span class="cut-tag">Destaque</span>':''}</div><div class="cut-info"><h3>${this.escape(c.name)}</h3><p>${this.escape(c.description)}</p><div class="cut-bottom"><span class="price">${this.money(c.price)}</span><button class="btn btn-gold" data-book-cut="${c.id}">Marcar ↗</button></div></div></article>`;
  },
  renderHome() {
    document.getElementById("featuredCuts").innerHTML=this.state.cuts.filter(c=>c.active&&c.featured).slice(0,3).map(c=>this.renderCutCard(c)).join("")||'<div class="admin-empty">Os cortes em destaque serão apresentados aqui.</div>';
    document.getElementById("homeFaqs").innerHTML=this.state.faqs.slice(0,3).map(f=>this.faqHtml(f)).join("");
    document.getElementById("announcement").textContent="✦ "+this.state.settings.announcement;
  },
  renderCuts() {
    const q=(document.getElementById("cutSearch")?.value||"").toLowerCase();
    document.getElementById("allCuts").innerHTML=this.state.cuts.filter(c=>c.active&&(`${c.name} ${c.description}`).toLowerCase().includes(q)).map(c=>this.renderCutCard(c)).join("")||'<div class="admin-empty">Não foram encontrados cortes.</div>';
  },
  faqHtml(f){return `<div class="faq-item"><div class="faq-question" data-faq="${f.id}">${this.escape(f.q)}<span class="faq-toggle">+</span></div><div class="faq-answer">${this.escape(f.a)}</div></div>`;},
  renderFaqs(){document.getElementById("allFaqs").innerHTML=this.state.faqs.map(f=>this.faqHtml(f)).join("")||'<div class="admin-empty">Ainda não existem perguntas frequentes.</div>';},
  renderAccount(){const u=this.user();if(!u)return;document.getElementById("accountAvatar").textContent=u.name.charAt(0).toUpperCase();document.getElementById("accountName").textContent=u.name;document.getElementById("accountEmail").textContent=u.email;this.renderAccountTab("overview");},
  renderAccountTab(tab){
    document.querySelectorAll("[data-account-tab]").forEach(b=>b.classList.toggle("selected",b.dataset.accountTab===tab));
    const u=this.user(), box=document.getElementById("accountContent"), mine=this.state.bookings.filter(b=>b.userId===u.id);
    if(tab==="overview") box.innerHTML=`<span class="eyebrow">A TUA ÁREA</span><h2>Olá, ${this.escape(u.name.split(" ")[0])}.</h2><p class="muted small">Acompanha a tua experiência na BarbeariaLux.</p><div class="stat-grid"><div class="stat-card"><span>Marcações totais</span><strong>${mine.length}</strong></div><div class="stat-card"><span>Na fila hoje</span><strong>${mine.filter(b=>b.date===new Date().toLocaleDateString("en-CA")&&!["Concluída","Cancelada"].includes(b.status)).length}</strong></div><div class="stat-card"><span>Notificações</span><strong>${this.state.notifications.filter(n=>n.userId===u.id&&!n.read).length}</strong></div></div><button class="btn btn-gold" data-action="book">+ Nova marcação</button><div class="admin-panel"><h3>Marcações recentes</h3>${this.bookingTable(mine.slice().reverse().slice(0,4))}</div>`;
    if(tab==="bookings") box.innerHTML=`<span class="eyebrow">O TEU HISTÓRICO</span><h2>As minhas marcações</h2><button class="btn btn-gold" data-action="book">+ Nova marcação</button><div class="admin-panel">${this.bookingTable(mine.slice().reverse())}</div>`;
    if(tab==="messages") box.innerHTML=`<span class="eyebrow">COMUNICAÇÃO</span><h2>As minhas mensagens</h2><button class="btn btn-gold" data-action="message">Enviar mensagem</button><div class="admin-panel">${this.state.messages.filter(m=>m.userId===u.id).map(m=>`<div class="message-card"><strong>${this.escape(m.subject)}</strong><p>${this.escape(m.body)}</p><small>${new Date(m.createdAt).toLocaleString("pt-PT")} • ${m.reply?"Respondida":"A aguardar resposta"}</small>${m.reply?`<p><b>Resposta:</b> ${this.escape(m.reply)}</p>`:""}</div>`).join("")||'<div class="admin-empty">Ainda não enviaste mensagens.</div>'}</div>`;
    if(tab==="profile") box.innerHTML=`<span class="eyebrow">DADOS PESSOAIS</span><h2>Meu perfil</h2><form id="profileForm" class="admin-panel form-stack"><div class="form-field"><label>Nome completo</label><input name="name" required value="${this.escape(u.name)}"></div><div class="form-field"><label>Telefone</label><input name="phone" value="${this.escape(u.phone||"")}"></div><div class="form-field"><label>Email</label><input value="${this.escape(u.email)}" disabled></div><button class="btn btn-gold">Guardar alterações</button></form>`;
  },
  bookingTable(rows){if(!rows.length)return '<div class="admin-empty">Ainda não existem marcações.</div>';return `<div class="data-table-wrap"><table class="data-table"><thead><tr><th>Nº</th><th>Data</th><th>Cortes</th><th>Total</th><th>Estado</th></tr></thead><tbody>${rows.map(b=>`<tr><td>#${b.number}</td><td>${b.date}</td><td>${this.escape(b.items.map(i=>i.name).join(", "))}</td><td>${this.money(b.total)}</td><td>${this.escape(b.status)}</td></tr>`).join("")}</tbody></table></div>`;},
  renderQueue(){Queue.render();},
  renderAdmin(tab){Admin.render(tab);}
};
BL.load();
document.getElementById("year").textContent=new Date().getFullYear();
document.addEventListener("click",e=>{
 const page=e.target.closest("[data-page]");if(page){e.preventDefault();BL.page(page.dataset.page);return;}
 const act=e.target.closest("[data-action]")?.dataset.action;
 if(act){if(act==="login"||act==="register")BL.openAuth(act);if(act==="logout")Auth.logout();if(act==="book")Bookings.open();if(act==="queue")BL.page("queue");if(act==="contact")Messages.contact();if(act==="message")Messages.open();return;}
 const book=e.target.closest("[data-book-cut]");if(book){Bookings.open(book.dataset.bookCut);return;}
 const faq=e.target.closest("[data-faq]");if(faq){faq.parentElement.classList.toggle("open");faq.querySelector(".faq-toggle").textContent=faq.parentElement.classList.contains("open")?"−":"+";return;}
 const at=e.target.closest("[data-account-tab]");if(at){BL.renderAccountTab(at.dataset.accountTab);return;}
 const ad=e.target.closest("[data-admin-tab]");if(ad){BL.renderAdmin(ad.dataset.adminTab);return;}
});
document.getElementById("modalClose").onclick=()=>BL.closeModal();
document.getElementById("modalBackdrop").addEventListener("click",e=>{if(e.target.id==="modalBackdrop")BL.closeModal();});
document.getElementById("mobileMenu").onclick=()=>document.getElementById("mainNav").classList.toggle("open");
document.getElementById("cutSearch").addEventListener("input",()=>BL.renderCuts());
document.getElementById("appLoadingRetry").addEventListener("click",()=>location.reload());
