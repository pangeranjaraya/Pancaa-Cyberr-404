window.PANCA_PLUGINS=window.PANCA_PLUGINS||[];
window.PANCA_PLUGINS.push({
  name:'Quote Random',
  description:'Contoh plugin kecil. Pola ini bisa kamu jadikan template feature baru.',
  mount(el){
    const quotes=['Pelan-pelan asal paham.','Error adalah petunjuk, bukan akhir.','Belajar hari ini, bangun besok.'];
    el.innerHTML='<button class="btn">KELUARKAN KATA</button><p style="margin-top:12px;color:#aaa"></p>';
    const b=el.querySelector('button'),p=el.querySelector('p'); b.onclick=()=>p.textContent=quotes[Math.floor(Math.random()*quotes.length)];
  }
});
