/* Vues Liste des clients et Suivi de client : tableaux filtrables reliés à l'API CRM. */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const norm = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const digits = v => String(v ?? '').replace(/\D/g, '');
  const isChecked = v => v === true || v === 1 || ['1','oui','yes','true','accepte','accepté','✓'].includes(norm(v));
  const htmlDate = v => {
    const s = String(v ?? '');
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const m = s.match(/^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})$/);
    return m ? `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}` : '';
  };
  const frDate = v => {
    const s = norm(v).replace(/\./g, '');
    const m = s.match(/^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/);
    if (!m) return htmlDate(v);
    const months = ['janv','fevr','mars','avr','mai','juin','juil','aout','sept','oct','nov','dec'];
    const ix = months.findIndex(x => m[2].startsWith(x));
    return ix < 0 ? '' : `${m[3]}-${String(ix + 1).padStart(2,'0')}-${m[1].padStart(2,'0')}`;
  };
  const icon = name => {
    const paths = {
      search:'<circle cx="10.5" cy="10.5" r="5.8"/><path d="m15 15 5 5"/>',
      euro:'<path d="M18 5.5a7 7 0 1 0 0 13M4 10h10M4 14h9"/>',
      plus:'<path d="M12 5v14M5 12h14"/>',
      zoom:'<path d="M4 5h16v14H4zM8 15l3-3 2 2 3-4 2 5"/>',
      calendar:'<rect x="4" y="5" width="16" height="15" rx="1"/><path d="M8 3v4M16 3v4M4 9h16"/>'
    };
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><circle class="icon-disc" cx="12" cy="12" r="11"/><g class="icon-line">${paths[name] || paths.search}</g></svg>`;
  };
  const defaultActions = ['À relancer','RDV confirmé','Terminé','Message vocal','Appel en absence','SMS envoyé','Email envoyé','Pas venu RDV','Pas intéressé','Contact erroné','Ne répond plus','Ne répond jamais'];
  let serverClients = [], legacyClients = [], official = {}, followupState = {}, clientRows = [], followupRows = [];
  let sortKey = 'last', sortDir = 1, officialLoaded = false, clientGridMounted = false, followupGridMounted = false, savingFollowups = 0;

  function personKey(last, first) { return `${norm(last)}|${norm(first)}`; }
  function findClientForLegacy(r, idx) {
    const phone = digits(r?.[6]) || digits(r?.[7]) || digits(r?.[8]);
    const last = norm(r?.[2]), first = norm(r?.[3]);
    return serverClients.find(c => (last && first && personKey(c.last_name, c.first_name) === `${last}|${first}` && (!phone || !digits(c.phone) || digits(c.phone).endsWith(phone.slice(-7)))) )
      || serverClients.find(c => phone && digits(c.phone) && (digits(c.phone).endsWith(phone.slice(-7)) || phone.endsWith(digits(c.phone).slice(-7))))
      || null;
  }
  function clientFollowupAction(x) {
    const phone=digits(x.phone), name=norm(`${x.last} ${x.first}`);
    const match=(Array.isArray(official.SU)?official.SU:[]).map((r,i)=>({r,i})).find(({r})=>{const p=digits(r?.[8]),n=norm(r?.[7]);return Boolean((phone&&p&&((phone.endsWith(phone.slice(-7))&&p.endsWith(phone.slice(-7)))||(p.endsWith(p.slice(-7))&&phone.endsWith(p.slice(-7)))))||(name&&n&&(n===name||n===norm(`${x.first} ${x.last}`))));});
    return match?(followupState[keyForFollowup(match.r,match.i)]?.action||match.r?.[5]||''):'';
  }
  function buildClientRows() {
    const used = new Set();
    clientRows = legacyClients.map((r, legacyIndex) => {
      let client = findClientForLegacy(r, legacyIndex);
      if (client && used.has(String(client.id))) client = null;
      if (client) used.add(String(client.id));
      return { legacy:r, legacyIndex, client, status:client?.kind || r[0] || 'Client', civility:client?.civility || r[1] || '', last:client?.last_name || r[2] || '', first:client?.first_name || r[3] || '', origin:client?.origin || r[4] || '', city:client?.city || r[5] || '', phone:client?.phone || r[6] || '', phoneAlt:r[7] || '', sms:isChecked(r[9]), newsletter:isChecked(r[10]), created:htmlDate(client?.created_at) };
    });
    const linked = new Set(clientRows.filter(x=>x.client).map(x=>String(x.client.id)));
    // Keep newly created server-side clients visible even if absent from the legacy official list.
    serverClients.forEach(client => { if (!linked.has(String(client.id))) clientRows.push({ legacy:[], legacyIndex:-1, client, status:client.kind || 'Client', civility:client.civility || '', last:client.last_name || '', first:client.first_name || '', origin:client.origin || '', city:client.city || '', phone:client.phone || '', phoneAlt:'', sms:false, newsletter:false, created:htmlDate(client.created_at) }); });
    clientRows.forEach(x=>{x.followupAction=clientFollowupAction(x);});
    clientRows.sort((a,b)=>a.last.localeCompare(b.last,'fr',{sensitivity:'base'}) || a.first.localeCompare(b.first,'fr',{sensitivity:'base'}));
  }
  function clientFilterShell() {
    return `<section class="cv-page client-page"><div class="cv-top"><label class="cv-search-label" for="cli-search">RECHERCHE RAPIDE</label><input id="cli-search" class="cv-search" type="search" placeholder="Entrer un mot clé et choisissez dans la liste" autocomplete="off"><button id="cli-export" class="cv-export">▧ EXPORTER AU FORMAT EXCEL</button></div><div class="cv-filter client-filters"><label>Créé à partir du<input id="cli-from" type="date"></label><label>Créé jusqu’au<input id="cli-to" type="date"></label><label>Provenances<select id="cli-origin"><option value="">Toutes les provenances</option></select></label><label>Type<select id="cli-kind"><option value="">Tous les types</option><option value="client">Client</option><option value="prospect">Prospect</option></select></label><label>Action de suivi<select id="cli-action"><option value="">Toutes les actions</option>${defaultActions.map(x=>`<option>${esc(x)}</option>`).join('')}</select></label><button id="cli-apply" class="cv-filter-btn">FILTRER LA RECHERCHE</button></div><div class="cv-results"><span id="cli-count" aria-live="polite"></span></div><div class="cv-grid-scroll"><div id="client-grid" class="gt cv-grid cv-client-grid" role="table" aria-label="Liste des clients"></div></div><div id="cli-empty" class="cv-empty" hidden>Aucun client ne correspond à ces critères.</div></section>`;
  }
  function clientGrid() {
    const root = $('#v-cli'); if (!root) return;
    if (!clientGridMounted) { root.innerHTML = clientFilterShell(); clientGridMounted = true; bindClientControls(root); }
    const grid = $('#client-grid', root); if (!grid) return;
    const headers = [['status','STATUS'],['civility','CIVILITÉ'],['last','NOM ▲'],['first','PRÉNOM'],['origin','PROVENANCE'],['city','VILLE'],['phone','TÉL'],['sms','SMS'],['newsletter','NEWSLETTER'],['actions','ACTION']];
    const cells = headers.map(([key,label])=>`<b${key==='actions'?'':' data-sort="'+key+'"'}>${label}</b>`).join('');
    const body = clientRows.map((x,order)=>{
      const status = /prospect/i.test(x.status) ? 'Prospect' : 'Client';
      const phones = [x.phone,x.phoneAlt].filter((v,i,a)=>v&&a.indexOf(v)===i);
      const phoneHtml = phones.length ? phones.map((v,i)=>`${i?'☎':'▯'} ${esc(v)}`).join('<br>') : '—';
      const legacyIndex = x.legacyIndex;
      return `<div class="cv-client-cell${order%2?' cv-even':''}" data-row="${order}">${esc(status)}${x.followupAction?`<small class="cv-action-mark">${esc(x.followupAction)}</small>`:''}</div><div class="cv-client-cell${order%2?' cv-even':''}">${esc(x.civility)}</div><div class="cv-client-cell${order%2?' cv-even':''} cv-name">${esc(x.last)}</div><div class="cv-client-cell${order%2?' cv-even':''}">${esc(x.first)}</div><div class="cv-client-cell${order%2?' cv-even':''}">${esc(x.origin || 'Non défini')}</div><div class="cv-client-cell${order%2?' cv-even':''}">${esc(x.city || '—')}</div><div class="cv-client-cell${order%2?' cv-even':''} cv-phone">${phoneHtml}</div><div class="cv-client-cell${order%2?' cv-even':''} cv-check">${x.sms?'<span aria-label="Oui">✓</span>':'—'}</div><div class="cv-client-cell${order%2?' cv-even':''} cv-check">${x.newsletter?'<span aria-label="Oui">✓</span>':'—'}</div><div class="cv-client-cell${order%2?' cv-even':''} cv-actions"><button class="cv-icon-btn" title="Voir la fiche client" aria-label="Voir la fiche client" data-a="fi" data-legacy-index="${legacyIndex}" data-client-id="${esc(x.client?.id||'')}">${icon('search')}</button><button class="cv-icon-btn" title="Facturer" aria-label="Facturer" data-a="fa" data-legacy-index="${legacyIndex}" data-client-id="${esc(x.client?.id||'')}">${icon('euro')}</button><button class="cv-icon-btn" title="Autres actions" aria-label="Autres actions" data-a="pl" data-legacy-index="${legacyIndex}" data-client-id="${esc(x.client?.id||'')}">${icon('plus')}</button></div>`;
    }).join('');
    grid.style.gridTemplateColumns = '88px 78px minmax(150px,1.5fr) minmax(115px,1fr) minmax(145px,1.15fr) minmax(180px,1.8fr) minmax(140px,1.2fr) 58px 112px 150px';
    grid.innerHTML = cells + body;
    populateOrigins($('#cli-origin', root), clientRows.map(x=>x.origin));
    applyClientFilters();
  }
  function populateOrigins(select, values) {
    if (!select) return;
    const previous = select.value;
    const items = [...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr',{sensitivity:'base'}));
    select.innerHTML = '<option value="">Toutes les provenances</option>' + items.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');
    if (items.includes(previous)) select.value = previous;
  }
  function applyClientFilters() {
    const root=$('#v-cli'), grid=$('#client-grid',root); if(!grid)return;
    const q=norm($('#cli-search',root)?.value), from=$('#cli-from',root)?.value||'', to=$('#cli-to',root)?.value||'', origin=$('#cli-origin',root)?.value||'', kind=norm($('#cli-kind',root)?.value||''), action=norm($('#cli-action',root)?.value||'');
    let shown=0;
    clientRows.forEach((x,i)=>{
      const hay=norm([x.status,x.civility,x.last,x.first,x.origin,x.city,x.phone,x.phoneAlt,x.followupAction].join(' '));
      const status=norm(x.status); const good=(!q||hay.includes(q))&&(!origin||x.origin===origin)&&(!kind||status.includes(kind))&&(!action||norm(x.followupAction)===action)&&(!from||(x.created&&x.created>=from))&&(!to||(x.created&&x.created<=to));
      for(let c=0;c<10;c++){const cell=grid.children[10+i*10+c];if(cell)cell.style.display=good?'':'none';}
      if(good)shown++;
    });
    $('#cli-count',root).textContent=`${shown.toLocaleString('fr-FR')} client${shown===1?'':'s'}`;
    $('#cli-empty',root).hidden=shown>0;
  }
  function bindClientControls(root) {
    $('#cli-search',root).addEventListener('input',applyClientFilters);
    ['cli-from','cli-to','cli-origin','cli-kind','cli-action'].forEach(id=>$('#'+id,root).addEventListener('change',applyClientFilters));
    $('#cli-apply',root).addEventListener('click',applyClientFilters);
    $('#cli-export',root).addEventListener('click',()=>{
      const q=norm($('#cli-search',root).value),from=$('#cli-from',root).value,to=$('#cli-to',root).value,origin=$('#cli-origin',root).value,kind=norm($('#cli-kind',root).value),action=norm($('#cli-action',root).value);
      const data=clientRows.filter(x=>{const hay=norm([x.status,x.civility,x.last,x.first,x.origin,x.city,x.phone,x.phoneAlt,x.followupAction].join(' '));return(!q||hay.includes(q))&&(!origin||x.origin===origin)&&(!kind||norm(x.status).includes(kind))&&(!action||norm(x.followupAction)===action)&&(!from||(x.created&&x.created>=from))&&(!to||(x.created&&x.created<=to));});
      const cols=['Statut','Civilité','Nom','Prénom','Provenance','Ville','Téléphone','SMS','Newsletter','Action de suivi'];
      const csv=[cols,...data.map(x=>[/prospect/i.test(x.status)?'Prospect':'Client',x.civility,x.last,x.first,x.origin,x.city,[x.phone,x.phoneAlt].filter(Boolean).join(' / '),x.sms?'Oui':'Non',x.newsletter?'Oui':'Non',x.followupAction||''])].map(row=>row.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(';')).join('\r\n');
      const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));a.download='liste-clients.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    });
    $('#client-grid',root).addEventListener('click',e=>{const h=e.target.closest('[data-sort]');if(!h)return;const k=h.dataset.sort;if(k==='actions')return;sortDir=sortKey===k?-sortDir:1;sortKey=k;clientRows.sort((a,b)=>{let av=a[k],bv=b[k];if(k==='sms'||k==='newsletter'){av=Number(a[k]);bv=Number(b[k]);}return String(av??'').localeCompare(String(bv??''),'fr',{numeric:true,sensitivity:'base'})*sortDir;});clientGrid();});
  }

  function keyForFollowup(r,i){let h=2166136261;for(const c of `${r?.[0]}|${r?.[1]}|${r?.[3]}|${r?.[7]}|${r?.[8]}|${i}`){h^=c.charCodeAt(0);h=Math.imul(h,16777619)}return `legacy-su-${(h>>>0).toString(36)}`;}
  function nextDate(x){return Object.prototype.hasOwnProperty.call(x.payload,'nextContactDate')?htmlDate(x.payload.nextContactDate):frDate(x.legacy[2]);}
  function followupRowsBuild(){
    followupRows=(Array.isArray(official.SU)?official.SU:[]).map((r,i)=>{const rowKey=keyForFollowup(r,i),payload=followupState[rowKey]||{};return{legacy:r,index:i,rowKey,payload,client:serverClients.find(c=>String(c.id)===String(payload.clientId||''))||null,name:r?.[7]||'',phone:r?.[8]||'',created:`${r?.[0]||''} ${r?.[1]||''}`.trim(),lastContact:r?.[2]||'',info:r?.[3]||'',origin:r?.[4]||'',action:payload.action||r?.[5]||'À relancer',type:payload.type||(/contact\s*formulaire/i.test(String(r?.[6]||''))?'Contact formulaire':'Échange client')};});
  }
  function followupShell(){return `<section class="cv-page followup-page"><div class="cv-follow-top"><div class="cv-follow-search"><label class="cv-search-label" for="fu-search">RECHERCHE RAPIDE</label><input id="fu-search" class="cv-search" type="search" placeholder="Entrer un mot clé et choisissez dans la liste" autocomplete="off"></div><aside class="cv-info"><strong>ℹ</strong> Les prospects sont les personnes à recontacter issues du site internet ou de l’option Échange située dans la fiche client. Associez une fiche existante ou créez une fiche client pour suivre leur dossier.</aside></div><div class="cv-filter followup-filters"><label>Prochain contact à partir du<span class="cv-date-picker"><input id="fu-from" type="date"><button type="button" class="cv-calendar-btn" data-open-date="fu-from" aria-label="Ouvrir le calendrier de date de début" title="Ouvrir le calendrier">▦</button></span></label><label>Prochain contact jusqu’au<span class="cv-date-picker"><input id="fu-to" type="date"><button type="button" class="cv-calendar-btn" data-open-date="fu-to" aria-label="Ouvrir le calendrier de date de fin" title="Ouvrir le calendrier">▦</button></span></label><label>Provenance<select id="fu-origin"><option value="">Toutes les provenances</option></select></label><label>Type<select id="fu-type"><option value="">Tous les types</option><option>Échange client</option><option>Contact formulaire</option></select></label><label>Action<select id="fu-action"><option value="">Toutes les actions</option>${defaultActions.map(x=>`<option>${esc(x)}</option>`).join('')}</select></label><button id="fu-apply" class="cv-filter-btn">FILTRER LA RECHERCHE</button></div><div class="cv-results"><span id="fu-count" aria-live="polite"></span><span id="fu-save-status" role="status"></span></div><div class="cv-grid-scroll"><div id="followup-grid" class="gt cv-grid cv-follow-grid" role="table" aria-label="Suivi des clients"></div></div><div id="fu-empty" class="cv-empty" hidden>Aucun suivi ne correspond à ces critères.</div><dialog id="fu-client-dialog" class="cv-dialog"><form method="dialog"><button class="cv-dialog-close" aria-label="Fermer">×</button></form><h3>Associer ou créer une fiche client</h3><p>Sélectionnez une fiche existante ou renseignez les champs manquants pour en créer une.</p><label>Rechercher une fiche<input id="fu-client-query" type="search" placeholder="Nom, prénom ou téléphone"></label><div id="fu-client-results" class="cv-client-results"></div><hr><label>Nom<input id="fu-new-last" type="text"></label><label>Prénom<input id="fu-new-first" type="text"></label><label>Téléphone<input id="fu-new-phone" type="tel"></label><label>Provenance<input id="fu-new-origin" type="text"></label><button id="fu-create-client" class="cv-filter-btn" type="button">CRÉER ET ASSOCIER</button></dialog></section>`;}
  function followupGrid(){
    const root=$('#v-csu');if(!root)return;
    if(!followupGridMounted){root.innerHTML=followupShell();followupGridMounted=true;bindFollowupControls(root);}
    followupRowsBuild();const grid=$('#followup-grid',root);if(!grid)return;
    const headers=['CRÉATION LE','PROCHAIN CONTACT LE','CLIENT','CRÉER UNE FICHE CLIENT','INFOS','PROVENANCE','PRESTATION','DATE PROCHAIN CONTACT','COMMENTAIRE','ACTION','ZOOM'];
    const header=headers.map(x=>`<b>${x}</b>`).join('');
    const body=followupRows.map((x,i)=>{const zebra=i%2?' cv-even':'';const matched=x.client;const status=x.action;const statusClass=/termin|confirm|envoy|relancer/i.test(status)?'cv-status-good':'cv-status-alert';return `<div class="cv-follow-cell${zebra}">${esc(x.created||'—')}</div><div class="cv-follow-cell${zebra}">${esc(x.lastContact||'—')}</div><div class="cv-follow-cell${zebra}"><button class="cv-client-pill" data-fu-open="${i}">${esc(x.name||'—')}<small>▯ ${esc(x.phone||'—')}</small></button></div><div class="cv-follow-cell${zebra}">${matched?`<span class="cv-linked">✓ Fiche liée</span>`:`<button class="cv-assoc" data-fu-assoc="${i}">Créer / associer</button>`}</div><div class="cv-follow-cell${zebra}">${esc(x.info||'—')}</div><div class="cv-follow-cell${zebra}">${esc(x.origin||'—')}</div><div class="cv-follow-cell${zebra}">${esc(x.payload.prestation||'—')}</div><div class="cv-follow-cell${zebra}"><input class="cv-edit cv-date" type="date" value="${esc(htmlDate(x.payload.nextContactDate))}" data-fu-field="nextContactDate" data-fu-row="${i}" aria-label="Date du prochain contact"></div><div class="cv-follow-cell${zebra}"><input class="cv-edit" type="text" value="${esc(x.payload.comment||'')}" placeholder="Saisissez un commentaire" data-fu-field="comment" data-fu-row="${i}" aria-label="Commentaire"></div><div class="cv-follow-cell${zebra}"><select class="cv-action-select ${statusClass}" data-fu-field="action" data-fu-row="${i}" aria-label="Action de suivi">${[...new Set([...defaultActions,status])].map(a=>`<option${a===status?' selected':''}>${esc(a)}</option>`).join('')}</select></div><div class="cv-follow-cell${zebra} cv-zoom-cell"><button class="cv-icon-btn" data-fu-zoom="${i}" title="Afficher le détail" aria-label="Afficher le détail">${icon('zoom')}</button></div><div class="cv-follow-detail" data-fu-detail="${i}" hidden><strong>Type :</strong> <select data-fu-field="type" data-fu-row="${i}"><option${x.type==='Échange client'?' selected':''}>Échange client</option><option${x.type==='Contact formulaire'?' selected':''}>Contact formulaire</option></select><span class="cv-save-row" aria-live="polite"></span><div>Créé : ${esc(x.created)} · Provenance : ${esc(x.origin||'—')} · Informations : ${esc(x.info||'—')}</div></div>`;}).join('');
    grid.style.gridTemplateColumns='minmax(105px,1.05fr) minmax(105px,1fr) minmax(160px,1.45fr) minmax(145px,1.35fr) minmax(175px,1.8fr) minmax(110px,1fr) minmax(75px,.7fr) minmax(125px,1.15fr) minmax(160px,1.4fr) minmax(190px,1.7fr) 70px';grid.innerHTML=header+body;populateOrigins($('#fu-origin',root),followupRows.map(x=>x.origin));applyFollowupFilters();
  }
  function applyFollowupFilters(){
    const root=$('#v-csu'),grid=$('#followup-grid',root);if(!grid)return;
    const q=norm($('#fu-search',root)?.value),from=$('#fu-from',root)?.value||'',to=$('#fu-to',root)?.value||'',origin=$('#fu-origin',root)?.value||'',type=norm($('#fu-type',root)?.value||''),action=norm($('#fu-action',root)?.value||'');let shown=0;
    followupRows.forEach((x,i)=>{const date=nextDate(x),hay=norm([x.created,x.lastContact,x.name,x.phone,x.info,x.origin,x.action,x.type,x.payload.comment].join(' '));const good=(!q||hay.includes(q))&&(!origin||x.origin===origin)&&(!type||norm(x.type)===type)&&(!action||norm(x.action)===action)&&(!from||(date&&date>=from))&&(!to||(date&&date<=to));for(let c=0;c<12;c++){const cell=grid.children[11+i*12+c];if(cell)cell.style.display=good?'':'none';}if(good)shown++;});$('#fu-count',root).textContent=`${shown} suivi${shown===1?'':'s'}`;$('#fu-empty',root).hidden=shown>0;
  }
  function bindFollowupControls(root){
    $('#fu-search',root).addEventListener('input',applyFollowupFilters);['fu-from','fu-to','fu-origin','fu-type','fu-action'].forEach(id=>$('#'+id,root).addEventListener('change',applyFollowupFilters));$('#fu-apply',root).addEventListener('click',applyFollowupFilters);root.querySelectorAll('[data-open-date]').forEach(button=>button.addEventListener('click',event=>{event.preventDefault();const field=$('#'+button.dataset.openDate,root);if(!field)return;try{if(typeof field.showPicker==='function')field.showPicker();else{field.focus();field.click();}}catch{field.focus();field.click();}}));
    $('#followup-grid',root).addEventListener('change',async e=>{const el=e.target.closest('[data-fu-field]');if(!el)return;const x=followupRows[Number(el.dataset.fuRow)],field=el.dataset.fuField;if(!x)return;const payload={...x.payload,[field]:el.value};try{await saveFollowup(x,payload,x.client?.id,el);}catch{}});
    $('#followup-grid',root).addEventListener('click',e=>{const z=e.target.closest('[data-fu-zoom]');if(z){const d=$(`[data-fu-detail="${z.dataset.fuZoom}"]`,root);d.hidden=!d.hidden;return;}const a=e.target.closest('[data-fu-assoc]');if(a){openClientPicker(Number(a.dataset.fuAssoc));return;}const p=e.target.closest('[data-fu-open]');if(p){const x=followupRows[Number(p.dataset.fuOpen)];if(x?.client){const trigger=[...document.querySelectorAll('#v-cli [data-a="fi"]')].find(b=>String(b.dataset.clientId)===String(x.client.id));if(trigger)trigger.click();else window.go?.('cli');}else openClientPicker(Number(p.dataset.fuOpen));}});
    $('#fu-client-query',root).addEventListener('input',renderClientPicker);
    $('#fu-create-client',root).addEventListener('click',async()=>{const i=Number(root.dataset.fuCurrent),x=followupRows[i];if(!x)return;const data={nom:$('#fu-new-last',root).value.trim(),prenom:$('#fu-new-first',root).value.trim(),tel:$('#fu-new-phone',root).value.trim(),prov:$('#fu-new-origin',root).value.trim(),civ:''};if(!data.nom||!data.prenom){$('#fu-new-last',root).focus();return;}const btn=$('#fu-create-client',root);btn.disabled=true;try{const client=await window.RelookingBusiness.createClient(data);x.client=client;const payload={...x.payload,clientId:client.id};await saveFollowup(x,payload,client.id);$('#fu-client-dialog',root).close();followupGrid();}catch(err){alert('Création impossible : '+(err.message||'erreur serveur'));}finally{btn.disabled=false;}});
  }
  async function saveFollowup(x,payload,clientId,el){const status=el?.closest('.cv-follow-cell')?.querySelector('.cv-save-row')||$('#fu-save-status');if(status)status.textContent='Enregistrement…';savingFollowups++;try{await window.RelookingBusiness.saveFollowup(x.rowKey,payload,clientId||x.client?.id);x.payload=payload;if(status)status.textContent='Enregistré';setTimeout(()=>{if(status?.isConnected)status.textContent='';},1800);}catch(err){if(status)status.textContent='Erreur — non enregistré';console.error('Enregistrement du suivi impossible',err);throw err;}finally{savingFollowups--;}}
  function openClientPicker(index){const root=$('#v-csu');root.dataset.fuCurrent=String(index);$('#fu-client-query',root).value='';$('#fu-new-last',root).value='';$('#fu-new-first',root).value='';$('#fu-new-phone',root).value=followupRows[index]?.phone||'';$('#fu-new-origin',root).value=followupRows[index]?.origin||'';$('#fu-client-dialog',root).showModal();renderClientPicker();}
  function renderClientPicker(){const root=$('#v-csu'),box=$('#fu-client-results',root);if(!box)return;const q=norm($('#fu-client-query',root).value);const found=serverClients.filter(c=>!q||norm([c.last_name,c.first_name,c.phone].join(' ')).includes(q)).slice(0,20);box.innerHTML=found.length?found.map(c=>`<button type="button" class="cv-pick-client" data-pick-client="${esc(c.id)}">${esc(c.last_name)} ${esc(c.first_name)} <small>${esc(c.phone||'')}</small></button>`).join(''):'<span>Aucun résultat correspondant.</span>';box.querySelectorAll('[data-pick-client]').forEach(b=>b.addEventListener('click',async()=>{const i=Number(root.dataset.fuCurrent),x=followupRows[i],client=serverClients.find(c=>String(c.id)===b.dataset.pickClient);if(!x||!client)return;try{x.client=client;const payload={...x.payload,clientId:client.id};await saveFollowup(x,payload,client.id);$('#fu-client-dialog',root).close();followupGrid();}catch(err){alert('Association impossible : '+(err.message||'erreur serveur'));}}));}
  function bindFollowupEvents(){window.addEventListener('business-followups',e=>{followupState=e.detail&&typeof e.detail==='object'?e.detail:{};if(followupGridMounted&&!savingFollowups)followupGrid();});window.addEventListener('business-clients',e=>{serverClients=Array.isArray(e.detail?.items)?e.detail.items:[];buildClientRows();if(clientGridMounted)clientGrid();if(followupGridMounted&&!$('#fu-client-dialog')?.open)followupGrid();});}
  async function start(){const c=$('#v-cli'),f=$('#v-csu');if(!c||!f)return;clientGrid();followupGrid();bindFollowupEvents();try{if(window.RelookingBusiness?.boot)await window.RelookingBusiness.boot(true);serverClients=window.RelookingBusiness?.state?.clients||[];followupState=window.RelookingBusiness?.state?.followups||{};const r=await fetch('/api/official',{credentials:'same-origin'});if(!r.ok)throw Error('Référentiel CRM indisponible');official=await r.json();legacyClients=Array.isArray(official.CL)?official.CL:[];officialLoaded=true;buildClientRows();clientGrid();followupGrid();}catch(err){console.error('Chargement des vues clients impossible',err);const msg='Les données du CRM n’ont pas pu être chargées. Vérifiez la session et réessayez.';$('#cli-count')?.replaceChildren(document.createTextNode(msg));$('#fu-count')?.replaceChildren(document.createTextNode(msg));}}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
