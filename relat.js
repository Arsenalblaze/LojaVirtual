// 👉 ATUALIZAR RELATÓRIO
verificarDia();

let relat =cliente +"   "+ contacto+"   " + lC; 
 
  relatorio.itens.push({
    nome: relat
  });

 //  relatorio.total += parseFloat(item.preco);
 carrinho.forEach((item)=>{
 
//relatorio.total += parseFloat(item.preco);
 
});

localStorage.setItem("relatorio", JSON.stringify(relatorio));


mostrarRelatorio();