const Auth = {
 open(mode){
  const register=mode==="register";
  BL.openModal(`<span class="eyebrow">BEM-VINDO À BARBEARIALUX</span><h2>${register?"Cria a tua conta.":"Entra na tua conta."}</h2><p>${register?"Regista-te para escolher o teu corte e garantir o teu lugar.":"Acede às tuas marcações e acompanha a tua vez."}</p>
  <form id="authForm" class="form-stack">${register?`<div class="form-field"><label>Nome completo</label><input name="name" required placeholder="O teu nome"></div><div class="form-field"><label>Telefone</label><input name="phone" required placeholder="923 000 000"></div>`:""}<div class="form-field"><label>Email</label><input name="email" type="email" required placeholder="email@exemplo.com"></div><div class="form-field"><label>Palavra-passe</label><input name="password" type="password" required minlength="8" placeholder="Mínimo 8 caracteres"></div><button class="btn btn-gold">${register?"Criar conta":"Entrar"}</button></form><div class="modal-foot">${register?'Já tens conta? <button data-auth-switch="login">Entrar</button>':'Ainda não tens conta? <button data-auth-switch="register">Criar conta</button>'}</div>`);
  document.querySelector("[data-auth-switch]")?.addEventListener("click",e=>this.open(e.target.dataset.authSwitch));
  document.getElementById("authForm").onsubmit=e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target));if(register)this.register(d);else this.login(d);};
 },
 async register(d){
  try{
   const result=await BL.api("/api/auth/register",{method:"POST",body:JSON.stringify(d)});
   if(!result.session){BL.toast(result.message);BL.closeModal();return;}
   BL.setSession(result.session);await BL.loadState();this.afterLogin();BL.toast("Conta criada com sucesso!");
  }catch(error){BL.toast(error.message,"error");}
 },
 async login(d){
  try{
   const result=await BL.api("/api/auth/login",{method:"POST",body:JSON.stringify(d)});
   BL.setSession(result.session);await BL.loadState();this.afterLogin();BL.toast("Sessão iniciada. Bem-vindo!");
  }catch(error){BL.toast(error.message,"error");}
 },
 afterLogin(){
  BL.closeModal();const u=BL.user();document.getElementById("headerActions").innerHTML=BL.isAdmin()?`<button class="btn btn-ghost" data-page="account">Minha conta</button><button class="btn btn-gold" data-page="admin">Painel admin</button>`:`<button class="btn btn-gold" data-page="account">Olá, ${BL.escape(u.name.split(" ")[0])} ▾</button>`;
  BL.page(BL.isAdmin()?"admin":"account");
 },
 logout(){BL.setSession(null);BL.loadState().then(()=>{BL.page("home");BL.toast("Sessão terminada.");}).catch(error=>BL.toast(error.message,"error"));}
};
document.addEventListener("submit",e=>{
 if(e.target.id==="profileForm"){e.preventDefault();const d=Object.fromEntries(new FormData(e.target));BL.api("/api/profile",{method:"PATCH",body:JSON.stringify(d)}).then(updated=>{Object.assign(BL.user(),updated);BL.renderAccount();BL.toast("Perfil atualizado.");}).catch(error=>BL.toast(error.message,"error"));}
});