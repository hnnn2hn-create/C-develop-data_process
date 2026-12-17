// Persistent health data stays in this browser profile.
const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today = () => new Date().toLocaleDateString('sv-SE');
const common = {past:'과거력',surgery:'수술력',allergy:'알레르기',meds:'현재 복용약'};
let db, visits=[], profile={}, urls=[];
let appointments=[];
async function loadAppointments(){
  appointments=await read('appointments');
  appointments.sort((a,b)=>a.time.localeCompare(b.time));
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
  const row=a=>'<button class="row" data-appt="'+esc(a.id)+'"><span><small>'+esc(a.time.replace('T',' ')+' · '+a.place)+'</small><br><strong>'+esc(a.title)+'</strong></span><span>준비 '+a.tasks.filter(t=>t.done).length+'/'+a.tasks.length+' ›</span></button>';
  const upcoming=appointments.filter(a=>a.time.slice(0,10)>=day);
  const past=appointments.filter(a=>a.time.slice(0,10)<day).reverse();
  $('schedules').innerHTML=(upcoming.map(row).join('')||'<p class="muted">예정된 일정이 없습니다.</p>')+(past.length?'<details><summary>지난 일정 '+past.length+'건</summary>'+past.map(row).join('')+'</details>':'');
  renderTodaySummary();
}
$('schedules').onclick=e=>{
  const button=e.target.closest('[data-appt]');
  if(button) appointmentDetail(appointments.find(a=>a.id===button.dataset.appt));
};
$('newSchedule').onclick=()=>editAppointment();
function editAppointment(a={tasks:[]}){
  const docs=visits.flatMap(v=>v.files.map((f,i)=>({key:v.id+':'+i,label:v.date+' · '+v.hospital+' · '+f.name})));
  show(a.id?'예약 · 검사 수정':'예약 · 검사 추가',form(
    field('apptTitle','진료 또는 검사명 *',a.title,'text','required')+
    field('apptTime','예약 일시 (한국 시간) *',a.time,'datetime-local','required')+
    field('apptPlace','장소',a.place)+
    '<label>방문 기록의 안내문<select id="guide"><option value="">연결하지 않음</option>'+
    docs.map(d=>'<option value="'+esc(d.key)+'">'+esc(d.label)+'</option>').join('')+'</select></label>'+
    field('prep','준비사항 (한 줄에 한 항목)',a.tasks.map(t=>t.text).join('\n'),'area')));
  $('guide').value=a.guide||'';
  $('form').onsubmit=async e=>{
    e.preventDefault();
    if(!val('apptTitle')){$('error').textContent='검사명 또는 진료명을 입력하세요.';return}
    const button=e.submitter;
    button.disabled=true;
    const labels=val('prep').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    const tasks=[...new Set(labels)].map(text=>({text,done:a.tasks.find(t=>t.text===text)?.done||false}));
    const record={id:a.id||crypto.randomUUID(),title:val('apptTitle'),time:val('apptTime'),place:val('apptPlace'),guide:val('guide'),tasks};
    try{
      await commit('appointments',store=>{
        if(!a.id){store.add(record);return}
        const request=store.get(a.id);
        request.onsuccess=()=>{
          if(!request.result){store.transaction.abort();return}
          const current=new Map(request.result.tasks.map(t=>[t.text,t.done]));
          record.tasks=record.tasks.map(t=>({...t,done:current.get(t.text)??t.done}));
          store.put(record);
        };
      });
      await loadAppointments();appointmentDetail(record);
    }
    catch{$('error').textContent='일정을 저장하지 못했습니다.';button.disabled=false}
  };
}
function appointmentDetail(a){
  show(a.title,'<p>'+esc(a.time.replace('T',' '))+' (한국 시간)<br>'+esc(a.place||'장소 미입력')+'</p><div id="guideLink"></div><h3>준비 체크리스트</h3>'+
    (a.tasks.map((t,i)=>'<label class="check"><input type="checkbox" data-task="'+i+'" '+(t.done?'checked':'')+'><span>'+esc(t.text)+'</span></label>').join('')||'<p>등록된 준비사항이 없습니다.</p>')+
    '<p class="note">내보낸 일정은 별도 사본입니다. 일정 변경·취소 시 기기 캘린더에서도 직접 수정하거나 삭제하세요.</p><div class="actions"><button class="primary" id="calendar">캘린더에 추가 (.ics)</button><button id="editAppt">수정</button><button id="deleteAppt">삭제</button></div>');
  if(a.guide){
    const [id,index]=a.guide.split(':');
    const file=visits.find(v=>v.id===id)?.files[index];
    if(file){const url=URL.createObjectURL(file);urls.push(url);$('guideLink').innerHTML='<a target="_blank" rel="noopener" href="'+url+'">안내문 열기 · '+esc(file.name)+'</a>'}
    else $('guideLink').textContent='연결된 안내문이 삭제되었습니다.';
  }
  $('body').querySelectorAll('[data-task]').forEach(box=>{
    box.onchange=async()=>{
      const task=a.tasks[Number(box.dataset.task)], checked=box.checked;
      box.disabled=true;
      try{
        await commit('appointments',store=>{
          const request=store.get(a.id);
          request.onsuccess=()=>{
            const current=request.result?.tasks.find(t=>t.text===task.text);
            if(!current){store.transaction.abort();return}
            current.done=checked;
            store.put(request.result);
          };
        });
        task.done=checked;await loadAppointments();
      }catch{box.checked=task.done;$('error').textContent='준비 항목을 저장하지 못했습니다. 일정을 다시 열어 확인하세요.'}
      finally{box.disabled=false}
    };
  });
  $('editAppt').onclick=()=>editAppointment(a);
  $('deleteAppt').onclick=async()=>{
    if(!confirm('이 일정을 삭제할까요? 기기 캘린더의 사본은 직접 삭제해야 합니다.'))return;
    try{await commit('appointments',s=>s.delete(a.id));await loadAppointments();$('modal').close()}
    catch{$('error').textContent='일정을 삭제하지 못했습니다.'}
  };
  $('calendar').onclick=()=>{
    const file=new Blob([calendarText(a)],{type:'text/calendar;charset=utf-8'});
    const link=document.createElement('a');link.href=URL.createObjectURL(file);
    link.download='예약-'+a.time.slice(0,10)+'.ics';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  };
}
function calendarText(a){
  const escapeText=s=>s.replace(/\\/g,'\\\\').replace(/\r\n|\n|\r/g,'\\n').replace(/[,;]/g,c=>'\\'+c);
  const stamp=d=>d.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Health Notebook//KO','BEGIN:VEVENT',
    'UID:'+a.id+'@health-notebook','DTSTAMP:'+stamp(new Date()),'DTSTART:'+stamp(new Date(a.time+'+09:00')),
    'SUMMARY:'+escapeText(a.title),'LOCATION:'+escapeText(a.place),'DESCRIPTION:'+escapeText(a.tasks.map(t=>t.text).join('\n')),
    'END:VEVENT','END:VCALENDAR'];
  const encoder=new TextEncoder();
  return lines.map(line=>{
    let result='',bytes=0;
    for(const char of line){
      const length=encoder.encode(char).length;
      if(bytes+length>75){result+='\r\n ';bytes=1}
      result+=char;bytes+=length;
    }
    return result;
  }).join('\r\n')+'\r\n';
}
const notice='기록은 이 브라우저에만 저장됩니다. 같은 프로필을 사용하는 사람이 볼 수 있으며 기기를 바꾸거나 사이트 데이터를 지우기 전에 백업 파일을 저장하세요.';
function release(){urls.forEach(URL.revokeObjectURL);urls=[]}
function show(title,html){release();$('modal').classList.remove('consultation-view');$('paper').replaceChildren();$('heading').textContent=title;$('body').innerHTML=html+'<p class="err" role="alert" id="error"></p>';if(!$('modal').open)$('modal').showModal();$('modal').scrollTop=0}
$('close').onclick=()=>$('modal').close();
$('modal').onclose=()=>{if(!$('modal').open){release();$('paper').replaceChildren()}};
function commit(store,action){return new Promise((resolve,reject)=>{const tx=db.transaction(store,'readwrite');tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);action(tx.objectStore(store))})}
function read(store){return new Promise((resolve,reject)=>{const r=db.transaction(store).objectStore(store).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
async function refresh(){[visits,[profile={}]]=await Promise.all([read('visits'),read('profile')]);visits.sort((a,b)=>b.date.localeCompare(a.date));const selected=$('dept').value;$('dept').innerHTML=options();$('dept').value=departments().includes(selected)?selected:'';list()}
function departments(){return [...new Set(visits.map(v=>v.dept))].sort()}
function options(){return '<option value="">전체 진료과</option>'+departments().map(s=>'<option>'+esc(s)+'</option>').join('')}
function list(){
  updateReviewButton();
  const from=$('visitFrom').value, to=$('visitTo').value;
  const reversed=Boolean(from&&to&&from>to);
  $('clearVisitPeriod').disabled=!from&&!to;
  for(const input of [$('visitFrom'),$('visitTo')])input.setAttribute('aria-invalid',String(reversed));
  $('visitPeriodMessage').hidden=!reversed;
  $('visitPeriodMessage').textContent=reversed?'방문 종료일은 시작일과 같거나 그 이후여야 합니다.':'';
  if(reversed){
    $('count').textContent='';
    $('list').replaceChildren();
    return;
  }
  const query=$('search').value.trim().toLowerCase();
  const department=$('dept').value, claim=$('claimFilter').value;
  const rows=visits.filter(visit=>
    (!from||visit.date>=from)&&(!to||visit.date<=to)&&
    (!claim||claimState(visit)===claim)&&(!department||visit.dept===department)&&
    [visit.hospital,visit.note,visit.care].join(' ').toLowerCase().includes(query));
  $('count').textContent=rows.length+'건';
  $('list').innerHTML=rows.map(visit=>'<button class="row" data-id="'+esc(visit.id)+'"><span><small>'+
    esc(visit.date)+' · '+esc(visit.dept)+'</small><br><strong>'+esc(visit.hospital)+'</strong></span><span class="claim-badge">'+
    esc(claimState(visit))+' ›</span></button>').join('')||'<p class="empty">'+
    (visits.length?'조건에 맞는 방문이 없습니다.':'아직 방문 기록이 없습니다.<br>첫 방문을 추가해 진료수첩을 시작하세요.')+'</p>';
}
$('visitFrom').onchange=list;
$('visitTo').onchange=list;
$('clearVisitPeriod').onclick=()=>{
  $('visitFrom').value=$('visitTo').value='';
  list();
  $('visitFrom').focus();
};
$('search').oninput=list;$('dept').onchange=list;$('list').onclick=e=>{const b=e.target.closest('[data-id]');if(b)detail(visits.find(v=>v.id===b.dataset.id))};
function field(key,label,value='',type='text',extra=''){return '<label>'+label+(type==='area'?'<textarea rows="2" id="'+key+'">'+esc(value)+'</textarea>':'<input id="'+key+'" type="'+type+'" value="'+esc(value)+'" '+extra+'>')+'</label>'}
const val=k=>$(k).value.trim();
function form(content){return '<form id="form">'+content+'<p class="note">'+notice+'</p><button class="primary">저장</button></form>'}
function submit(action){$('form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await action();await refresh();$('modal').close();$('status').textContent='저장했습니다.'}catch(err){$('error').textContent='저장 실패 · '+(err.message||'기기 저장 공간을 확인하세요.')}finally{b.disabled=false}}}
function edit(v={files:[]}){show(v.id?'방문 수정':'방문 추가',form(field('date','방문일 *',v.date||today(),'date','required')+field('hospital','기관명 *',v.hospital,'text','required')+field('department','진료과',v.dept)+field('onset','증상 발생일',v.onset,'date')+field('note','증상 · 본인 메모',v.note,'area')+field('care','검사 · 치료 내용',v.care,'area')+'<label>검사 상태<select id="stage"><option>해당 없음</option><option>예약</option><option>완료</option></select></label><label>서류 추가 (사진 또는 PDF)<input id="files" type="file" accept="image/jpeg,image/png,application/pdf" multiple></label><div id="names"></div><label>검사·치료 내용의 출처<select id="source"></select></label>'));
let files=[...v.files];function fileList(source){$('names').innerHTML=files.map(f=>'<small>'+esc(f.name)+'</small>').join('<br>');$('source').innerHTML='<option value="">본인 기록</option>'+files.map((f,i)=>'<option value="'+i+'">'+esc(f.name)+'</option>').join('');$('source').value=source??''}
installDepartmentHelper();fileList(v.source);$('stage').value=v.stage||'해당 없음';$('files').onchange=()=>{const picked=[...$('files').files];const bad=picked.find(f=>!['image/png','image/jpeg','application/pdf'].includes(f.type));if(bad){$('error').textContent='지원하지 않는 파일: '+bad.name}else{files.push(...picked);fileList($('source').value);$('error').textContent=''}$('files').value=''};
submit(async()=>{if(!val('hospital'))throw Error('기관명을 입력하세요.');const row={id:v.id||crypto.randomUUID(),date:val('date'),hospital:val('hospital'),dept:val('department')||'미분류',onset:val('onset'),note:val('note'),care:val('care'),stage:val('stage'),source:val('source'),files};try{await saveVisit(row,Boolean(v.id))}catch{throw Error(row.hospital+' 방문과 첨부를 저장하지 못했습니다. 기기 저장 공간을 확인하세요.')}})}
function source(v){return v.files[v.source]?.name||'본인 기록'}
function detail(v){show(v.hospital,'<p>'+esc(v.date)+' · '+esc(v.dept)+'</p><h3>본인 메모</h3><p class="content">'+esc(v.note||'미입력')+(v.onset?' (발생일 '+esc(v.onset)+')':'')+'</p><h3>검사 · 치료</h3><p class="content">'+esc(v.care||'미입력')+'</p><small>검사 상태 '+esc(v.stage)+' · 출처 '+esc(source(v))+'</small><h3>첨부 서류</h3><div id="links"></div><section id="claimPanel"></section><div class="actions"><button id="visitToSummary">한 장 요약에 추가</button><button id="modify">방문 수정</button><button id="remove">방문 삭제</button></div>');$('links').innerHTML=v.files.map(f=>{const url=URL.createObjectURL(f);urls.push(url);return '<div><a target="_blank" rel="noopener" href="'+url+'">'+esc(f.name)+'</a></div>'}).join('')||'첨부 없음';installClaimPanel(v);installVisitSummaryAction(v);$('modify').onclick=()=>edit(v);$('remove').onclick=async()=>{if(!confirm('이 방문과 첨부 서류를 함께 삭제할까요?'))return;try{await commit('visits',s=>s.delete(v.id));await refresh();$('modal').close();$('status').textContent='방문과 첨부를 삭제했습니다.'}catch{$('error').textContent='삭제하지 못했습니다.'}}}
$('history').onclick=()=>{show('공통 건강 이력',form((medications.some(m=>!m.stopped)?'<p class="note">복약 체크에서 관리 중인 약 · '+esc(medications.filter(m=>!m.stopped).map(m=>m.name).join(', '))+'</p>':'')+Object.entries(common).map(([k,l])=>field(k,l,profile[k],'area')).join('')+field('reaction','약·조영제 이상반응',profile.reaction,'area')+'<label class="check"><input type="checkbox" id="confirmed">입력한 약을 현재 복용 중임을 확인합니다.</label>'+field('checked','마지막 확인일',profile.checked||today(),'date','required')));submit(async()=>{if(val('meds')&&val('meds')!==(profile.meds||'').trim()&&!$('confirmed').checked)throw Error('현재 복용 여부를 확인하세요.');const data=Object.fromEntries(Object.keys(common).map(k=>[k,val(k)]));await updateProfile({...data,reaction:val('reaction'),checked:val('checked')})})};
$('add').onclick=()=>edit();
$('card').onclick=()=>{show('진료 전 카드','<label>가져갈 진료과<select id="cardDept">'+options()+'</select></label><div id="choices"></div>'+field('questions','이번 진료에서 물어볼 질문','','area')+'<h3>인쇄 미리보기</h3><div class="preview" id="preview"></div><p id="length"></p><button class="primary" id="print">인쇄 / PDF 저장</button>');$('cardDept').value=$('dept').value;
function choose(){
  const rows=visits.filter(v=>!val('cardDept')||v.dept===val('cardDept'));
  $('choices').innerHTML=rows.map(v=>'<fieldset class="card-visit" data-visit="'+esc(v.id)+'"><legend><label class="check"><input type="checkbox" data-include checked>'+esc(v.date+' · '+v.hospital)+'</label></legend><label class="check"><input type="checkbox" data-note checked>증상 메모</label><label class="check"><input type="checkbox" data-care checked>검사·치료 및 출처</label></fieldset>').join('');
  preview();
}
function preview(){
  const commonItems=Object.entries(common).map(([key,label])=>{
    let value=key==='meds'?cardMedications():profile[key];
    return '<p><b>'+label+'</b>　'+esc(value||'미입력')+'</p>';
  });
  const dates=medications.filter(m=>!m.stopped&&m.confirmedOn).map(m=>m.confirmedOn);
  if(profile.meds&&profile.checked)dates.push(profile.checked);
  if(dates.length)commonItems.push('<p>복용약 최근 확인일 · '+esc(dates.sort().pop())+'</p>');
  const selected=[];
  for(const group of $('choices').querySelectorAll('[data-visit]')){
    const included=group.querySelector('[data-include]').checked;
    const note=group.querySelector('[data-note]'),care=group.querySelector('[data-care]');
    note.disabled=care.disabled=!included;
    if(!included)continue;
    const v=visits.find(item=>item.id===group.dataset.visit);
    const lines=['<strong>'+esc([v.date,v.hospital,v.dept].join(' · '))+'</strong>'];
    if(note.checked)lines.push('본인 메모 · '+esc(v.note||'미입력')+(v.onset?' (발생일 '+esc(v.onset)+')':''));
    if(care.checked)lines.push('검사·치료 · '+esc(v.care||'미입력')+' ('+esc(v.stage)+' / '+esc(source(v))+')');
    selected.push('<p>'+lines.join('<br>')+'</p>');
  }
  const reaction=profile.reaction?'<section class=\"card-reaction\"><h2>약·조영제 이상반응</h2><p>'+esc(profile.reaction)+'</p></section>':'';
  const html='<h1>진료 전 요약 카드</h1>'+reaction+'<h2>공통 건강 이력</h2><p>공통 이력 확인일 · '+esc(profile.checked||'미입력')+'</p>'+commonItems.join('')+
    '<h2>'+esc(val('cardDept')||'전체 진료과')+' 방문 경과</h2>'+(selected.join('')||'<p>선택한 방문 없음</p>')+
    '<h2>진료 질문</h2><p>'+esc(val('questions')||'미입력')+'</p>';
  $('preview').innerHTML=html;$('paper').innerHTML=html;
  const over=$('paper').offsetHeight>264*96/25.4;
  $('length').textContent=over?'한 장을 넘습니다. 포함할 방문·메모·검사 항목이나 질문을 줄여주세요.':'A4 한 장 · 인쇄 설정에서 A4, 배율 100%를 선택하세요.';
  $('print').disabled=over;
}
$('choices').onchange=preview;$('cardDept').onchange=choose;$('questions').oninput=preview;
$('print').onclick=()=>window.print();choose();
};
async function start(){for(const k of ['add','card','history','newSchedule','addMed','familyCopy'])$(k).disabled=true;try{db=await new Promise((resolve,reject)=>{const r=indexedDB.open(exampleMode?'health-notebook-example':'health-notebook',3);r.onupgradeneeded=event=>{for(const store of ['visits','profile','appointments','medications','doses'])if(!r.result.objectStoreNames.contains(store))r.result.createObjectStore(store,{keyPath:'id'});if(exampleMode&&event.oldVersion===0)seedExample(r.transaction)};r.onblocked=()=>{ $('status').textContent='업데이트하려면 나의 진료수첩의 다른 탭을 닫아주세요.' };r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});db.onversionchange=()=>db.close();await refresh();await loadAppointments();await loadMeds();$('status').textContent='';for(const k of ['add','card','history','newSchedule','addMed','familyCopy'])$(k).disabled=false}catch{$('status').textContent='이 브라우저에서 기기 저장소를 열 수 없습니다. 일반 브라우저 창에서 다시 열어주세요.'}}




const periods=['아침','점심','저녁'];
const drugSearch='https://nedrug.mfds.go.kr/searchDrug';
let medications=[], doseRecords=[];
function cardMedications(){
  const names=(profile.meds||'').split('\n').filter(Boolean);
  return [...new Set([...names,...medications.filter(m=>!m.stopped).map(m=>m.name)])].join('\n');
}
function koreanDay(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date())}
async function loadMeds(){
  [medications,doseRecords]=await Promise.all([read('medications'),read('doses')]);
  const picker=$('doseDay');
  picker.max=koreanDay();picker.disabled=false;
  if(!picker.value||picker.value>picker.max)picker.value=picker.max;
  renderDoses();
  renderTodaySummary();
}
function doseKey(m,date,period){return [m.id,date,period].join('/')}
function visibleDosePeriods(med,day,records){
  if(day<med.start||(med.stopped&&day>med.stopped))return [];
  return med.periods.filter(period=>day!==med.stopped||records.has(doseKey(med,day,period)));
}
function renderDoses(){
  const day=$('doseDay').value;
  const records=new Map(doseRecords.map(r=>[r.id,r.state]));
  const rows=[];
  for(const med of medications){
    if(day<med.start || (med.stopped && day>med.stopped))continue;
    const slots=visibleDosePeriods(med,day,records);
    const controls=slots.map(p=>{
      const state=records.get(doseKey(med,day,p))||'미확인';
      return '<label>'+p+'<select data-period="'+p+'" aria-label="'+esc(med.name+' '+p)+'">'+
        ['미확인','복용함','건너뜀'].map(s=>'<option '+(s===state?'selected':'')+'>'+s+'</option>').join('')+'</select></label>';
    }).join('');
    rows.push('<section class="dose-item" data-med="'+med.id+'"><h3>'+esc(med.name)+'</h3>'+
      (med.stopped?'<small>복용 중단일 · '+esc(med.stopped)+'</small>':'')+
      '<div class="dose-slots">'+controls+'</div><div class="actions"><a target="_blank" rel="noreferrer" href="'+esc(med.url||drugSearch)+'">'+(med.url?'확인한 제품 안내':'식약처 제품 검색')+'</a>'+
      (!med.stopped?'<button data-stop>복용 중단 기록</button>':'')+'</div></section>');
  }
  $('doseList').innerHTML=rows.join('')||'<p class="muted">이 날짜에 등록된 복약 회차가 없습니다.</p>';
}
$('doseDay').onchange=()=>{if(!$('doseDay').value||$('doseDay').value>koreanDay())$('doseDay').value=koreanDay();renderDoses()};
$('addMed').onclick=()=>{
  const names=(profile.meds||'').split('\n').filter(Boolean);
  show('복용약 등록',form(field('drugName','제품명과 함량 *','','text','required list="knownDrugs"')+
    '<datalist id="knownDrugs">'+names.map(n=>'<option value="'+esc(n)+'"></option>').join('')+'</datalist>'+
    field('drugStart','기록 시작일',koreanDay(),'date','required max="'+koreanDay()+'"')+
    '<fieldset><legend>복용 회차</legend>'+periods.map(p=>'<label class="check"><input type="checkbox" name="period" value="'+p+'">'+p+'</label>').join('')+'</fieldset>'+
    '<p><a href="'+drugSearch+'" target="_blank" rel="noreferrer">식약처에서 제품 확인</a></p>'+
    field('drugURL','확인한 제품의 상세 페이지 주소 (선택)','','url')+
    '<label class="check"><input type="checkbox" required>현재 복용 중인 제품과 회차를 확인했습니다.</label>'));
  $('form').onsubmit=async e=>{
    e.preventDefault();
    const button=e.submitter;
    const selected=[...document.querySelectorAll('[name=period]:checked')].map(c=>c.value);
    const name=val('drugName');
    if(!name||!selected.length){$('error').textContent='제품명과 복용 회차를 입력하세요.';return}
    let url=val('drugURL');
    if(url){
      const u=new URL(url);
      if(u.origin!=='https://nedrug.mfds.go.kr'||!/^\/pbp\/CCBBB01\/getItemDetail(?:Cache)?$/.test(u.pathname)||!/^\d+$/.test(u.searchParams.get('itemSeq')||'')){
        $('error').textContent='식약처 제품 상세 주소를 입력하거나 비워 두세요.';return
      }
      url=u.href;
    }
    const medication={id:crypto.randomUUID(),name,periods:selected,start:val('drugStart'),confirmedOn:koreanDay(),url};
    button.disabled=true;
    try{
      await new Promise((resolve,reject)=>{
        const tx=db.transaction(['medications','profile'],'readwrite');
        let duplicate=false;
        tx.oncomplete=resolve;
        tx.onabort=()=>reject(Error(duplicate?'이미 복약 체크에 등록된 제품입니다.':'복용약을 저장하지 못했습니다.'));
        const meds=tx.objectStore('medications'), all=meds.getAll();
        all.onsuccess=()=>{
          if(all.result.some(m=>!m.stopped&&m.name===name)){duplicate=true;tx.abort();return}
          meds.add(medication);
          const store=tx.objectStore('profile'), request=store.get('self');
          request.onsuccess=()=>{
            const saved=request.result;
            if(saved?.meds)store.put({...saved,meds:saved.meds.split('\n').filter(line=>line.trim()!==name).join('\n')});
          };
        };
      });
      await refresh();$('doseDay').value=koreanDay();await loadMeds();$('modal').close();
    }catch(err){$('error').textContent=err.message;button.disabled=false}
  };
};
$('doseList').onchange=async e=>{
  const select=e.target.closest('[data-period]');if(!select)return;
  const id=select.closest('[data-med]').dataset.med;
  const date=$('doseDay').value, period=select.dataset.period,state=select.value;
  select.disabled=true;
  try{
    await new Promise((resolve,reject)=>{
      const tx=db.transaction(['medications','doses'],'readwrite');
      tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
      const med=tx.objectStore('medications').get(id),doses=tx.objectStore('doses');
      med.onsuccess=()=>{
        const m=med.result,key=doseKey({id},date,period);
        const previous=doses.get(key);
        previous.onsuccess=()=>{
          if(!m||date<m.start||date>koreanDay()||!m.periods.includes(period)||(m.stopped&&(date>m.stopped||(date===m.stopped&&!previous.result)))){tx.abort();return}
          doses.put({id:key,state});
        };
      };
    });
    $('status').textContent=period+' 복약 기록을 '+state+' 상태로 저장했습니다.';
  }catch{$('status').textContent='복약 기록을 저장하지 못했습니다.'}
  await loadMeds();
};
$('doseList').onclick=async e=>{
  const button=e.target.closest('[data-stop]');if(!button)return;
  const med=medications.find(m=>m.id===button.closest('[data-med]').dataset.med);
  if(!confirm(med.name+' 복용을 오늘 중단한 것으로 기록할까요? 이전 기록과 오늘 체크한 회차는 보관합니다.'))return;
  try{await commit('medications',store=>store.put({...med,stopped:koreanDay()}));await loadMeds()}
  catch{$('status').textContent='중단 상태를 저장하지 못했습니다.'}
};
$('familyCopy').onclick=async()=>{
  let schedules;
  try{
    schedules=await read('appointments');
    schedules.sort((a,b)=>a.time.localeCompare(b.time));
  }catch{
    $('status').textContent='가족 전달본에 넣을 일정을 불러오지 못했습니다.';
    return;
  }
  $('paper').replaceChildren();
  if(!schedules.length){
    show('가족 전달본','<p>등록된 일정이 없습니다. 예약이나 검사 일정을 먼저 추가하세요.</p><button id="familyAdd">일정 추가</button>');
    $('familyAdd').onclick=()=>editAppointment();
    return;
  }
  const choices=schedules.map((a,index)=>
    '<section class="family-choice"><label><input type="checkbox" data-schedule="'+index+'"><strong>'+
    esc(a.time.replace('T',' ')+' · '+a.title)+'</strong></label>'+
    '<div class="family-tasks" hidden>'+a.tasks.map((task,i)=>
      '<label><input type="checkbox" data-prep="'+i+'">'+esc(task.text)+'</label>').join('')+'</div></section>'
  ).join('');
  show('가족 전달본','<p>가족에게 전달할 일정과 준비 항목을 선택하세요.</p><div id="familyChoices">'+choices+
    '</div><h3>전달 내용 미리보기</h3><div class="preview" id="familyPreview"></div>'+
    '<p class="note">전달한 사본은 회수할 수 없습니다. 일정이 바뀌면 새 사본을 전달하세요.</p>'+
    '<button class="primary" id="familyPrint" disabled>인쇄 / PDF 저장</button>');
  function updatePreview(){
    const sections=[];
    for(const box of $('familyChoices').querySelectorAll('[data-schedule]:checked')){
      const a=schedules[Number(box.dataset.schedule)];
      const tasks=[...box.closest('section').querySelectorAll('[data-prep]:checked')].map(input=>{
        const task=a.tasks[Number(input.dataset.prep)];
        return '<li>'+(task.done?'준비 완료':'준비 전')+' · '+esc(task.text)+'</li>';
      });
      sections.push('<section><h2>'+esc(a.title)+'</h2><p>'+esc(a.time.replace('T',' '))+' (한국 시간)</p>'+
        (a.place?'<p>장소 · '+esc(a.place)+'</p>':'')+(tasks.length?'<ul>'+tasks.join('')+'</ul>':'')+'</section>');
    }
    const html=sections.length?'<div class="family-sheet"><h1>가족 돌봄 일정표</h1>'+sections.join('')+'</div>':'';
    $('familyPreview').innerHTML=html||'일정을 선택하면 전달할 내용이 여기에 표시됩니다.';
    $('paper').innerHTML=html;
    $('familyPrint').disabled=!html;
  }
  $('familyChoices').onchange=event=>{
    if(event.target.hasAttribute('data-schedule')){
      const tasks=event.target.closest('section').querySelector('.family-tasks');
      tasks.hidden=!event.target.checked;
      if(tasks.hidden)tasks.querySelectorAll('input').forEach(input=>input.checked=false);
    }
    updatePreview();
  };
  $('familyPrint').onclick=()=>window.print();
  updatePreview();
};
// The domain names follow AI Hub 71874. The search terms are local editorial rules.
const departmentTerms = {
  '내과':['내과','심전도','심장초음파','두근거림','혈압','위내시경','대장내시경','혈당'],
  '피부과':['피부과','두드러기','여드름','피부 발진','아토피'],
  '안과':['안과','안압','시력','망막','백내장','안저검사'],
  '이비인후과':['이비인후과','청력','이명','코막힘','비염','편도'],
  '비뇨의학과':['비뇨의학과','전립선','요로결석','방광경'],
  '산부인과':['산부인과','산전검사','자궁','난소'],
  '정신건강의학과':['정신건강의학과','공황','우울증','불안장애'],
  '소아청소년과':['소아청소년과','영유아검진','소아과'],
  '신경과/신경외과':['신경과','신경외과','뇌파검사','근전도','편두통']
};
function departmentCandidates(note,care){
  const normalize=s=>s.normalize('NFKC').replace(/\s+/g,'');
  const fields=[note||'',care||''].map(normalize);
  const matches=[];
  for(const [domain,terms] of Object.entries(departmentTerms)){
    const hits=terms.filter(term=>fields.some(text=>text.includes(normalize(term))));
    if(hits.length)matches.push({domain,hits});
  }
  return matches.sort((a,b)=>b.hits.length-a.hits.length||a.domain.localeCompare(b.domain,'ko')).slice(0,3);
}
function updateReviewButton(){
  const count=visits.filter(v=>v.dept==='미분류').length;
  $('reviewDept').hidden=count===0;
  $('reviewDept').textContent='미분류 메모에서 진료과 찾기 · '+count+'건';
}
$('reviewDept').onclick=()=>{
  const pending=visits.filter(v=>v.dept==='미분류').map(v=>({visit:v,candidates:departmentCandidates(v.note,v.care)}));
  const domains=[...new Set(pending.flatMap(entry=>entry.candidates.map(c=>c.domain)))].sort();
  show('미분류 메모에서 진료과 찾기','<label>진료과 후보로 찾기<select id="reviewFilter"><option value="">전체 미분류 메모</option>'+
    domains.map(d=>'<option>'+esc(d)+'</option>').join('')+'<option value="-">후보 없음</option></select></label><div id="reviewRows"></div>');
  function render(){
    const filter=val('reviewFilter');
    const rows=pending.filter(({candidates})=>!filter||(filter==='-'?!candidates.length:candidates.some(c=>c.domain===filter)));
    $('reviewRows').innerHTML=rows.map(({visit,candidates})=>
      '<button class="row" data-review="'+esc(visit.id)+'"><span><small>'+esc(visit.date)+'</small><br><strong>'+
      esc(visit.hospital)+'</strong><span class="dept-match">'+esc((visit.note||visit.care||'메모 없음').slice(0,80))+
      '</span><small>'+esc(candidates.length?'후보 · '+candidates.map(c=>c.domain).join(', '):'후보 없음')+'</small></span>검토 ›</button>'
    ).join('')||'<p>해당하는 미분류 메모가 없습니다.</p>';
  }
  $('reviewFilter').onchange=render;
  $('reviewRows').onclick=e=>{
    const b=e.target.closest('[data-review]');
    if(b)edit(visits.find(v=>v.id===b.dataset.review));
  };
  render();
};
function installDepartmentHelper(){
  const panel=document.createElement('section');
  panel.className='dept-helper';
  $('care').closest('label').after(panel);
  panel.innerHTML='<strong>진료과 검색 보조</strong><p><small>메모와 검사·치료 내용에 나온 표현을 찾습니다. 실제 방문과는 서류를 보고 선택하거나 직접 입력하세요.</small></p><div id="candidateList"></div>';
  function render(){
    const matches=departmentCandidates(val('note'),val('care'));
    $('candidateList').innerHTML=matches.map(c=>'<button type="button" data-domain="'+esc(c.domain)+'">'+
      esc(c.domain)+'<small class="dept-match">'+esc(c.hits.join(', '))+'</small></button>').join('')||
      '<small>일치하는 후보가 없습니다. 진료과를 모르면 미분류로 저장할 수 있습니다.</small>';
  }
  $('candidateList').onclick=e=>{
    const b=e.target.closest('[data-domain]');
    if(!b)return;
    if(b.dataset.domain==='신경과/신경외과'){
      $('candidateList').innerHTML=['신경과','신경외과'].map(d=>'<button type="button" data-domain="'+d+'">'+d+'</button>').join('');
      return;
    }
    $('department').value=b.dataset.domain;
    $('department').focus();
  };
  $('note').addEventListener('input',render);
  $('care').addEventListener('input',render);
  render();
}
const claimStates=['청구 전','청구완료','지급완료'];
function claimState(visit){
  return claimStates.includes(visit.claimStatus)?visit.claimStatus:claimStates[0];
}
function updateVisit(id,changes){
  return commit('visits',store=>{
    const request=store.get(id);
    request.onsuccess=()=>{
      if(!request.result){store.transaction.abort();return}
      store.put({...request.result,...changes});
    };
  });
}
function saveVisit(row,existing){
  return existing?updateVisit(row.id,row):commit('visits',store=>store.add(row));
}
$('claimFilter').onchange=list;
function installClaimPanel(visit){
  $('claimPanel').innerHTML='<h3>실손 진행 상태</h3><label>내가 확인한 상태<select id="claimSelect">'+
    claimStates.map(state=>'<option>'+state+'</option>').join('')+'</select></label>'+
    (exampleMode?'<p class="muted">가상 영수증을 확인한 뒤 청구완료 또는 지급완료를 선택해 보세요.</p>':
      '<a href="https://www.silson24.or.kr/claim/web/" target="_blank" rel="noreferrer noopener">실손24에서 청구하기 ↗</a>'+
      '<p class="muted">청구 후 이 방문의 상태를 직접 변경하세요.</p>')+
    '<small id="claimMessage" role="status"></small>';
  const select=$('claimSelect'),message=$('claimMessage');
  select.value=claimState(visit);
  select.onchange=async()=>{
    const status=select.value;
    select.disabled=true;
    try{
      await updateVisit(visit.id,{claimStatus:status});
      visit.claimStatus=status;
      const local=visits.find(v=>v.id===visit.id);
      if(local)local.claimStatus=status;
      list();
      message.textContent=status+' 상태로 저장했습니다.';
    }catch{
      select.value=claimState(visit);
      message.textContent='상태를 저장하지 못했습니다. 방문 기록을 다시 열어 확인하세요.';
    }finally{select.disabled=false}
  };
}






$('openGuide').onclick=()=>{
  show('이렇게 사용하세요','<div id="guideContent"></div><div class="actions"><button id="guideHistory" class="primary">건강 이력 입력하기</button><a class="example-link" id="guideExample" href="#example-kim">김영호 어르신 예시 체험</a><button id="guidePrint">안내 인쇄 / PDF 저장</button></div>');
  $('guideContent').append($('guideTemplate').content.cloneNode(true));
  $('guideHistory').disabled=$('history').disabled;
  $('guideHistory').onclick=()=>$('history').click();
  $('guideExample').onclick=event=>{
    if(!exampleMode)return;
    event.preventDefault();
    $('modal').addEventListener('close',()=>{
      $('examplePanel').querySelector('[data-example-action="exampleCard"]')?.focus();
    },{once:true});
    $('modal').close();
  };
  const printable=$('guideContent').firstElementChild.cloneNode(true);
  printable.querySelectorAll('details').forEach(section=>section.open=true);
  const title=document.createElement('h1');
  title.textContent='나의 진료수첩 · 이렇게 사용하세요';
  $('paper').replaceChildren(title,printable);
  $('guidePrint').onclick=()=>window.print();
};


const exampleMode = location.hash === '#example-kim';
window.addEventListener('hashchange',()=>{
  if((location.hash==='#example-kim')!==exampleMode)location.reload();
});
function exampleDate(offset){
  const date = new Date(koreanDay()+'T00:00:00Z');
  date.setUTCDate(date.getUTCDate()+offset);
  return date.toISOString().slice(0,10);
}
function exampleAttachment(title,lines){
  const canvas=document.createElement('canvas');
  canvas.width=800;canvas.height=420;
  const page=canvas.getContext('2d');
  page.fillStyle='#fff';page.fillRect(0,0,800,420);
  page.fillStyle='#16483e';page.font='bold 33px sans-serif';page.fillText(title,40,70);
  page.fillStyle='#253b36';page.font='25px sans-serif';
  lines.forEach((line,index)=>page.fillText(line,40,128+index*48));
  page.fillStyle='#6b4e31';page.fillText('가상 환자 체험용 · 제출용 서류 아님',40,376);
  const bytes=Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),c=>c.charCodeAt(0));
  return new File([bytes],'가상 '+title+'.png',{type:'image/png'});
}
function seedExample(transaction){
  const put=(store,value)=>transaction.objectStore(store).add(value);
  const visitDate=exampleDate(-3), examDate=exampleDate(4), today=koreanDay();
  put('profile',{id:'self',past:'2014년 고혈압 진단. 2020년 오른쪽 무릎 골관절염 진단.',
    surgery:'2021년 오른쪽 눈 백내장 수술.',allergy:'페니실린 계열 항생제 복용 후 두드러기. 정확한 제품명은 모름.',checked:today,
    summary:['## 순환기내과 방문 경과',visitDate+' 가상마을의원 방문. 계단을 오른 뒤 가슴이 두근거렸다고 메모함.',
      examDate+' 심장초음파 예약. 예약안내문과 복용약 목록을 가져갈 예정.',
      '## 이번 진료에서 확인하고 싶은 항목','• 두근거림이 다시 생기면 어떤 내용을 기록해 올까요?'].join('\n'),
    summaryUpdatedAt:new Date().toISOString()});
  put('visits',{id:'kim-cardio',hospital:'가상마을의원',dept:'순환기내과',date:visitDate,onset:exampleDate(-5),
    note:'계단을 오른 뒤 가슴이 두근거렸다. 지속 시간은 잘 모르겠다.',care:examDate+' 심장초음파 예약.',
    stage:'예약',source:'0',files:[exampleAttachment('심장초음파 예약안내문',[
      '김영호 · 가상마을의원',examDate+' 오전 10시 · 본관 2층 검사실','안내문 지참 · 현재 복용약 목록 챙기기'
    ])]});
  put('visits',{id:'kim-ortho',hospital:'가상마을의원',dept:'정형외과',date:exampleDate(-10),
    note:'오래 걸으면 오른쪽 무릎이 아팠다.',care:'무릎 엑스레이 검사.',stage:'완료',source:'',
    files:[exampleAttachment('진료비 영수증',['김영호 · 가상마을의원 정형외과','진료일 '+exampleDate(-10),'본인 부담금 12,000원 (예시)'])]});
  put('visits',{id:'kim-review',hospital:'가상동네병원',dept:'미분류',date:exampleDate(-1),
    note:'두근거림을 이야기했고 혈압을 쟀다.',care:'심전도 검사.',stage:'완료',source:'',files:[]});
  put('appointments',{id:'kim-exam',title:'심장초음파 검사',time:examDate+'T10:00',place:'가상마을의원 본관 2층 검사실',
    guide:'kim-cardio:0',tasks:[{text:'안내문 지참',done:false},{text:'현재 복용약 목록 챙기기',done:false}]});
  put('medications',{id:'kim-am',name:'암로디핀 5mg',periods:['아침'],start:exampleDate(-14),confirmedOn:today});
  put('medications',{id:'kim-pm',name:'아토르바스타틴 10mg',periods:['저녁'],start:exampleDate(-14),confirmedOn:today});
  put('doses',{id:doseKey({id:'kim-am'},exampleDate(-1),'아침'),state:'복용함'});
}
async function resetExample(){
  if(!exampleMode||db?.name!=='health-notebook-example')return;
  if(!confirm('예시 모드에서 추가하거나 수정한 기록을 지우고 김영호 어르신의 처음 기록으로 돌아갈까요?'))return;
  const button=$('resetExample'), status=$('exampleResetStatus');
  button.disabled=true;
  status.hidden=false;
  status.textContent='예시 기록을 복원하고 있습니다.';
  try{
    await new Promise((resolve,reject)=>{
      const stores=Array.from(db.objectStoreNames);
      const transaction=db.transaction(stores,'readwrite');
      transaction.oncomplete=resolve;
      transaction.onabort=reject;
      try{
        for(const store of stores)transaction.objectStore(store).clear();
        seedExample(transaction);
      }catch{
        transaction.abort();
      }
    });
    location.reload();
  }catch{
    status.textContent='예시 기록을 초기화하지 못했습니다. 다시 시도하세요.';
    button.disabled=false;
  }
}
async function openExample(){
  if(exampleMode){
    document.body.classList.add('example-mode');
    document.querySelector('.hero h1').textContent='김영호 어르신의 진료수첩';
    document.querySelector('.hero p').textContent='가상 기록으로 방문 정리부터 실손 상태 관리까지 연습하세요.';
    $('exampleLink').textContent='내 기록으로 돌아가기';
    $('exampleLink').href=location.pathname+location.search;
  }
  await start();
  if(!exampleMode||$('add').disabled)return;
  const actions={
    exampleCard:()=>{
      $('card').click();
      if(departments().includes('순환기내과')){
        $('cardDept').value='순환기내과';$('cardDept').onchange();
      }
    },
    exampleAppointment:()=>{
      const exam=appointments.find(item=>item.id==='kim-exam');
      if(exam)appointmentDetail(exam);
      else editAppointment();
    },
    exampleDose:()=>{
      $('doseDay').value=koreanDay();
      $('doseDay').onchange();
      $('doseTitle').focus();
    },
    familyCopy:()=>$('familyCopy').click(),
    summaryOpen:()=>$('summaryOpen').click(),
    exampleReview:()=>{
      if(!$('reviewDept').hidden){$('reviewDept').click();return}
      const visit=visits.find(item=>item.id==='kim-review');
      if(visit)edit(visit);
      else edit();
    },
    exampleClaim:()=>{
      const visit=visits.find(item=>item.id==='kim-ortho');
      if(visit)detail(visit);
      else edit();
    }
  };
  $('resetExample').onclick=resetExample;
  $('examplePanel').hidden=false;
  $('examplePanel').onclick=event=>{
    const button=event.target.closest('[data-example-action]');
    if(button)actions[button.dataset.exampleAction]();
  };
}


const backupStores=['visits','profile','appointments','medications','doses'];
const backupLabels=['방문','공통 건강 이력','예약','복용약','복약 체크'];
function fileData(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(',')[1]);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(file);
  });
}
async function createBackup(){
  const tx=db.transaction(backupStores,'readonly');
  const entries=await Promise.all(backupStores.map(name=>new Promise((resolve,reject)=>{
    const request=tx.objectStore(name).getAll();
    request.onsuccess=()=>resolve([name,request.result]);
    request.onerror=()=>reject(request.error);
  })));
  const records=Object.fromEntries(entries);
  records.visits=await Promise.all(records.visits.map(async visit=>({...visit,files:await Promise.all(visit.files.map(async file=>({
    name:file.name,type:file.type,data:await fileData(file)
  })))})));
  return {format:'health-notebook-backup',version:1,created:new Date().toISOString(),records};
}
function decodeBackup(document){
  const {format,version,records}=document||{};
  const invalid=()=>{throw Error('나의 진료수첩 백업 파일의 형식이나 기록이 올바르지 않습니다.')};
  if(format!=='health-notebook-backup'||version!==1||!records)invalid();
  const text=v=>typeof v==='string';
  const opt=v=>v===undefined||text(v);
  const date=v=>text(v)&&/^\d{4}-\d{2}-\d{2}$/.test(v);
  const id=v=>text(v)&&/^[a-zA-Z0-9_-]+$/.test(v);
  const validators={
    visits:v=>id(v.id)&&date(v.date)&&text(v.hospital)&&text(v.dept)
      &&[v.onset,v.note,v.care,v.stage,v.source].every(opt)&&Array.isArray(v.files),
    profile:v=>v.id==='self'&&[v.past,v.surgery,v.allergy,v.meds,v.checked,v.reaction,v.summary,v.summaryUpdatedAt].every(opt),
    appointments:v=>id(v.id)&&text(v.title)&&text(v.place)&&opt(v.guide)
      &&text(v.time)&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v.time)
      &&Number.isFinite(Date.parse(v.time+'+09:00'))&&Array.isArray(v.tasks)
      &&v.tasks.every(t=>t&&text(t.text)&&typeof t.done==='boolean'),
    medications:v=>id(v.id)&&text(v.name)&&date(v.start)&&(!v.stopped||date(v.stopped))
      &&Array.isArray(v.periods)&&v.periods.every(p=>periods.includes(p))
      &&(!v.url||text(v.url)&&/^https:\/\/nedrug\.mfds\.go\.kr\//.test(v.url)),
    doses:v=>text(v.id)&&/^[\w-]+\/\d{4}-\d{2}-\d{2}\/(아침|점심|저녁)$/.test(v.id)
      &&['미확인','복용함','건너뜀'].includes(v.state)
  };
  for(const name of backupStores){
    const rows=records[name];
    if(!Array.isArray(rows)||!rows.every(v=>v&&validators[name](v))||new Set(rows.map(v=>v.id)).size!==rows.length)invalid();
  }
  records.visits=records.visits.map(visit=>({...visit,files:visit.files.map(file=>{
    if(!file||!text(file.name)||!text(file.data)||!['image/jpeg','image/png','application/pdf'].includes(file.type))invalid();
    const bytes=Uint8Array.from(atob(file.data),c=>c.charCodeAt(0));
    return new File([bytes],file.name,{type:file.type});
  })}));
  return records;
}
function restoreBackup(records){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(backupStores,'readwrite');
    tx.oncomplete=resolve;
    tx.onabort=reject;
    try{
      for(const name of backupStores){
        const store=tx.objectStore(name);
        store.clear();
        for(const row of records[name])store.add(row);
      }
    }catch{tx.abort()}
  });
}
$('backupOpen').onclick=()=>{
  if(exampleMode||db?.name!=='health-notebook')return;
  show('백업 · 복원','<p>방문, 첨부 서류, 일정, 복약 기록을 파일 하나에 저장합니다. 파일에는 건강정보가 들어 있으니 안전한 곳에 보관하세요.</p>'+
    '<button class="primary" id="backupDownload">백업 파일 저장</button><hr><label>복원할 백업 파일<input id="backupFile" type="file" accept=".json,application/json"></label>'+
    '<p id="backupSummary" role="status"></p><div class="actions"><button id="backupAppend" disabled>방문 기록만 추가</button><button id="backupRestore" disabled>이 백업으로 교체</button></div>');
  const download=$('backupDownload'), picker=$('backupFile'), restore=$('backupRestore'), summary=$('backupSummary'), error=$('error');
  const append=$('backupAppend');
  let records;
  download.onclick=async()=>{
    download.disabled=true;
    try{
      const data=await createBackup();
      const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
      const link=document.createElement('a');link.href=url;link.download='나의 진료수첩-백업-'+koreanDay()+'.json';link.click();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    }catch{error.textContent='백업을 만들지 못했습니다.'}
    finally{download.disabled=false}
  };
  picker.onchange=async()=>{
    records=undefined;restore.disabled=append.disabled=true;summary.textContent='';error.textContent='';
    const file=picker.files[0];if(!file)return;
    try{
      const parsed=decodeBackup(JSON.parse(await file.text()));
      if(picker.files[0]!==file)return;
      records=parsed;
      summary.textContent=backupStores.map((key,i)=>backupLabels[i]+' '+records[key].length+'건').join(' · ');
      restore.disabled=false;
      append.disabled=records.visits.length===0;
    }catch{if(picker.files[0]===file)error.textContent='나의 진료수첩에서 저장한 백업 파일을 선택하세요.'}
  };
  append.onclick=async()=>{
    if(!records?.visits.length)return;
    const batch=records.visits;
    picker.disabled=restore.disabled=append.disabled=true;
    error.textContent='';
    let added=0;
    try{
      await commit('visits',store=>{
        for(const visit of batch){
          const existing=store.getKey(visit.id);
          existing.onsuccess=()=>{
            if(existing.result!==undefined)return;
            store.add(visit);
            added++;
          };
        }
      });
      await refresh();
      summary.textContent='방문 '+added+'건을 추가했습니다. 같은 기록 '+(batch.length-added)+'건은 건너뛰었습니다.';
    }catch{error.textContent='방문 기록 추가를 완료하지 못했습니다.'}
    finally{picker.disabled=restore.disabled=append.disabled=false}
  };
  restore.onclick=async()=>{
    if(!records||!confirm('현재 개인 수첩의 기록 전체를 이 백업 파일의 기록으로 교체할까요?'))return;
    picker.disabled=restore.disabled=append.disabled=download.disabled=true;
    try{await restoreBackup(records);location.reload()}
    catch{error.textContent='복원하지 못했습니다. 기존 기록은 유지됩니다.';picker.disabled=restore.disabled=download.disabled=false;append.disabled=!records.visits.length}
  };
};
openExample().then(()=>{
  if(!$('add').disabled){$('todaySummary').hidden=false;$('summaryOpen').disabled=false}
  $('backupOpen').hidden=exampleMode||$('add').disabled;
});

function nextScheduledAppointment(){
  const koreaNow=new Date(Date.now()+9*60*60*1000).toISOString().slice(0,16);
  return appointments.find(appointment=>appointment.time>=koreaNow);
}
function renderTodaySummary(){
  const day=koreanDay();
  const records=new Map(doseRecords.map(row=>[row.id,row.state]));
  const counts={복용함:0,건너뜀:0,미확인:0};
  let total=0;
  for(const medication of medications){
    for(const period of visibleDosePeriods(medication,day,records)){
      counts[records.get(doseKey(medication,day,period))||'미확인']++;
      total++;
    }
  }
  $('todayDoses').textContent=total?Object.entries(counts).map(([state,count])=>state+' '+count+'회').join(' · '):'오늘 기록할 복약 회차가 없습니다.';
  $('todayDoseAction').textContent=total?'오늘 복약 열기':'복용약 등록';
  $('todayDoseAction').onclick=()=>{
    if(!total){$('addMed').click();return}
    const picker=$('doseDay');
    picker.max=koreanDay();
    picker.value=picker.max;
    renderDoses();
    $('doseTitle').focus();
  };

  const next=nextScheduledAppointment();
  const appointmentText=$('nextAppointment');
  if(next){
    const prep=next.tasks.length?'준비 '+next.tasks.filter(task=>task.done).length+'/'+next.tasks.length:'등록된 준비사항 없음';
    appointmentText.textContent=[next.title,next.time.replace('T',' ')+' (한국 시간)',next.place,prep].filter(Boolean).join(' · ');
  }else appointmentText.textContent='예정된 예약이 없습니다.';
  $('nextAppointmentAction').textContent=next?'예약 열기':'일정 추가';
  $('nextAppointmentAction').onclick=()=>{
    const current=nextScheduledAppointment();
    if(current)appointmentDetail(current);
    else editAppointment();
  };
}

document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&!$('todaySummary').hidden)renderTodaySummary();
});
setInterval(()=>{
  if(!document.hidden&&!$('todaySummary').hidden)renderTodaySummary();
},60000);




function updateProfile(changes){
  return commit('profile',store=>{
    const request=store.get('self');
    request.onsuccess=()=>{
      const saved=request.result||{};
      const patch=typeof changes==='function'?changes(saved):changes;
      if(patch)store.put({...saved,...patch,id:'self'});
    };
  });
}
function summaryMarkup(summary){
  return summary.split(/\r?\n/).filter(line=>line.trim()).map(line=>{
    if(line.startsWith('## '))return '<h3>'+esc(line.slice(3))+'</h3>';
    return '<p>'+esc(line)+'</p>';
  }).join('');
}
function savedSummaryMarkup(){
  const updated=profile.summaryUpdatedAt;
  const formatted=updated&&Number.isFinite(Date.parse(updated))
    ?new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Seoul'}).format(new Date(updated))
    :'기록 없음';
  return '<p class="summary-updated">최근 수정 · '+esc(formatted)+'</p>'+
    '<article class="saved-summary">'+summaryMarkup(profile.summary)+'</article>';
}
const questionsHeading='## 이번 진료에서 확인하고 싶은 항목';
function summaryQuestionSection(summary){
  const lines=summary.split(/\r?\n/);
  const start=lines.findIndex(line=>[questionsHeading,'## 진료 질문','## 이번 진료 질문'].includes(line.trim()));
  const next=lines.findIndex((line,index)=>index>start&&/^##\s+/.test(line));
  const end=next===-1?lines.length:next;
  const questions=[];
  if(start!==-1){
    for(let index=start+1;index<end;index++){
      const match=lines[index].match(/^\s*[•*-]\s+(.+?)\s*$/);
      if(match)questions.push({index,text:match[1]});
    }
  }
  return {lines,start,end,questions};
}
function summaryWithQuestion(summary,question){
  const {lines,start,end,questions}=summaryQuestionSection(summary);
  if(questions.some(item=>item.text===question))return summary;
  const item='• '+question;
  if(start===-1)return [summary.trimEnd(),questionsHeading+'\n'+item].filter(Boolean).join('\n\n');
  let insertion=end;
  while(insertion>start+1&&!lines[insertion-1].trim())insertion--;
  lines.splice(insertion,0,item);
  return lines.join('\n');
}
function openSavedSummary(){
  const questions=summaryQuestionSection(profile.summary||'').questions;
  show('진료 전 한 장 요약',
    '<div class="actions summary-actions">'+(profile.summary?'<button class="primary" id="summaryPresent">진료실 보기</button>':'')+
    '<button id="summaryQuestion">진료 질문 추가</button>'+(questions.length?'<button id="summaryQuestionEdit">진료 질문 관리</button>':'')+
    '<button id="summaryEdit">'+(profile.summary?'요약 수정':'요약 작성')+'</button></div>'+
    (profile.summary?savedSummaryMarkup():
      '<p>아직 저장한 요약이 없습니다. 진료 때 보여줄 내용을 작성해 두세요.</p>'));
  function editQuestion(original){
    show(original?'진료 질문 수정':'진료 질문 추가','<form id="form">'+field('questionText','이번 진료에서 물어볼 질문',original?.text||'','text','required')+
      '<div class="actions"><button class="primary">질문 저장</button><button id="questionBack" type="button">요약 보기</button></div></form>');
    $('questionBack').onclick=()=>$('summaryOpen').click();
    $('questionText').focus();
    $('form').onsubmit=async event=>{
      event.preventDefault();
      const question=val('questionText');
      if(!question){$('error').textContent='질문을 입력하세요.';return}
      const button=event.submitter;
      button.disabled=true;
      let conflict='';
      try{
        await updateProfile(saved=>{
          const previous=saved.summary||'';
          let summary;
          if(original){
            if(question===original.text)return;
            const {lines,questions}=summaryQuestionSection(previous);
            const matches=questions.filter(item=>item.text===original.text);
            const match=matches.length===1?matches[0]:matches.find(item=>item.index===original.index);
            if(!match){conflict='이 질문이 다른 탭에서 변경됐습니다. 요약 보기에서 최신 질문을 확인하세요.';return}
            if(questions.some(item=>item.text===question)){conflict='같은 질문이 이미 있습니다.';return}
            lines[match.index]='• '+question;
            summary=lines.join('\n');
          }else summary=summaryWithQuestion(previous,question);
          if(summary!==previous)return {summary,summaryUpdatedAt:new Date().toISOString()};
        });
        if(conflict){
          $('error').textContent=conflict;
          button.disabled=false;
          return;
        }
        [profile={}]=await read('profile');
        openSavedSummary();
      }catch{
        $('error').textContent='질문을 저장하지 못했습니다. 다시 시도하세요.';
        button.disabled=false;
      }
    };
  }
  $('summaryQuestion').onclick=()=>editQuestion();
  function showQuestionList(focusedIndex){
    const current=summaryQuestionSection(profile.summary||'').questions;
    show('진료 질문 관리','<div id="questionChoices">'+current.map((question,index)=>
      '<div class="question-row"><p>'+esc(question.text)+'</p><div class="question-tools">'+
      '<button data-question="'+index+'" aria-label="'+esc(question.text)+' 수정">수정</button>'+
      '<button data-move="-1" data-index="'+index+'" aria-label="'+esc(question.text)+' 위로" '+(index===0?'disabled':'')+'>위로</button>'+
      '<button data-move="1" data-index="'+index+'" aria-label="'+esc(question.text)+' 아래로" '+(index===current.length-1?'disabled':'')+'>아래로</button>'+
      '</div></div>').join('')+'</div><p id="questionListStatus" role="status"></p>'+
      '<div class="actions"><button id="questionListBack">요약 보기</button></div>');
    const list=$('questionChoices');
    list.onclick=async event=>{
      const choice=event.target.closest('[data-question]');
      if(choice){editQuestion(current[Number(choice.dataset.question)]);return}
      const move=event.target.closest('[data-move]');
      if(!move)return;
      const from=Number(move.dataset.index), to=from+Number(move.dataset.move);
      move.disabled=true;
      try{
        let moved=false;
        await updateProfile(saved=>{
          const {lines,questions}=summaryQuestionSection(saved.summary||'');
          if(questions.length!==current.length||questions.some((question,index)=>question.text!==current[index].text))return;
          const first=questions[from].index,second=questions[to].index;
          [lines[first],lines[second]]=[lines[second],lines[first]];
          moved=true;
          return {summary:lines.join('\n'),summaryUpdatedAt:new Date().toISOString()};
        });
        [profile={}]=await read('profile');
        if(list!==$('questionChoices'))return;
        showQuestionList(moved?to:undefined);
        $('questionListStatus').textContent=moved?'질문 순서를 저장했습니다.':
          '다른 화면에서 질문이 바뀌어 최신 목록을 불러왔습니다.';
      }catch{
        if(list!==$('questionChoices'))return;
        $('error').textContent='질문 순서를 저장하지 못했습니다.';
        move.disabled=false;
      }
    };
    if(Number.isInteger(focusedIndex))list.querySelector('[data-question="'+focusedIndex+'"]')?.focus();
    $('questionListBack').onclick=()=>$('summaryOpen').click();
  }
  if(questions.length)$('summaryQuestionEdit').onclick=()=>showQuestionList();
  if(profile.summary){
    $('summaryPresent').onclick=()=>{
      show('진료 전 한 장 요약',savedSummaryMarkup());
      const modal=$('modal');
      modal.classList.add('consultation-view');
      const sections=[...modal.querySelectorAll('.saved-summary h3')];
      const jump=$('summaryJump');
      const jumpButton=$('summaryGo');
      jump.replaceChildren(new Option('항목 선택',''));
      $('summaryJumpLabel').hidden=jumpButton.hidden=sections.length===0;
      jumpButton.disabled=true;
      sections.forEach((section,index)=>{
        section.tabIndex=-1;
        jump.add(new Option(section.textContent,String(index)));
      });
      jump.onchange=()=>{jumpButton.disabled=jump.value===''};
      jumpButton.onclick=()=>{
        if(jump.value==='')return;
        const section=sections[Number(jump.value)];
        section.focus({preventScroll:true});
        const offset=section.getBoundingClientRect().top-modal.getBoundingClientRect().top;
        modal.scrollTop+=offset-modal.querySelector('.dialoghead').offsetHeight-12;
      };
      $('summaryNormal').onclick=()=>{
        openSavedSummary();
        $('summaryPresent').focus();
      };
      $('summaryNormal').focus();
    };
  }
  $('summaryEdit').onclick=()=>{
    const originalSummary=profile.summary||'';
    show('한 장 요약 수정','<form id="form"><label>진료 요약<textarea id="summaryText" rows="14">'+esc(profile.summary||'')+
      '</textarea></label><p class="muted">소제목은 줄 맨 앞에 ## 을 붙이면 됩니다.</p>'+
      '<div class="actions"><button class="primary">저장</button><button id="summaryBack" type="button">요약 보기</button></div></form>');
    $('summaryBack').onclick=openSavedSummary;
    $('form').onsubmit=async event=>{
      event.preventDefault();
      const button=event.submitter;
      button.disabled=true;
      try{
        const summary=val('summaryText');
        if(summary!==originalSummary){
          let changed=false;
          await updateProfile(saved=>{
            changed=(saved.summary||'')!==originalSummary;
            if(!changed)return {summary,summaryUpdatedAt:summary?new Date().toISOString():''};
          });
          if(changed){
            $('error').textContent='다른 화면에서 요약이 바뀌었습니다. 현재 작성 내용을 확인한 뒤 최신 요약을 열어 수정해 주세요.';
            button.disabled=false;
            return;
          }
        }
        await refresh();
        openSavedSummary();
      }catch{
        $('error').textContent='요약을 저장하지 못했습니다. 다시 시도하세요.';
        button.disabled=false;
      }
    };
  };
}
$('summaryOpen').onclick=async()=>{
  try{
    [profile={}]=await read('profile');
    openSavedSummary();
  }catch{$('status').textContent='저장한 요약을 불러오지 못했습니다. 다시 시도하세요.'}
};


function installVisitSummaryAction(visit){
  const button=$('visitToSummary');
  const fields=[
    {id:'includeVisitNote',label:'본인 메모',value:visit.note,
      context:visit.onset?' (증상 발생일 '+visit.onset+')':''},
    {id:'includeVisitCare',label:'검사·치료',value:visit.care,
      context:' ('+[visit.stage&&visit.stage!=='해당 없음'?'검사 상태: '+visit.stage:'',
        '출처: '+source(visit).replace(/s+/g,' ')].filter(Boolean).join(' · ')+')'}
  ].filter(field=>field.value?.trim());
  button.disabled=fields.length===0;
  button.onclick=()=>{
    const heading='## 방문 · '+[visit.date,visit.dept,visit.hospital].map(value=>value.replace(/\s+/g,' ').trim()).join(' · ');
    show('한 장 요약에 방문 추가','<p>'+esc(heading.slice(3))+'</p><form id="form">'+fields.map(field=>
      '<label class="check"><input type="checkbox" id="'+field.id+'" checked>'+field.label+'</label>'+
      '<p class="content">'+esc(field.value+field.context)+'</p>').join('')+
      '<div class="actions"><button class="primary">선택한 내용 추가</button><button id="visitSummaryBack" type="button">방문으로 돌아가기</button></div></form>');
    $('visitSummaryBack').onclick=()=>detail(visit);
    $('form').onsubmit=async event=>{
      event.preventDefault();
      const selected=fields.filter(field=>$(field.id).checked);
      if(!selected.length){$('error').textContent='추가할 항목을 선택하세요.';return}
      const block=[heading,...selected.map(field=>field.label+' · '+field.value.trim().replace(/\r?\n/g,'\n  ')+field.context)].join('\n');
      const save=event.submitter;
      save.disabled=true;
      try{
        let added=false;
        await updateProfile(saved=>{
          const previous=saved.summary||'';
          if(previous.split(/(?=^## )/m).some(section=>section.trim()===block))return;
          added=true;
          return {summary:[previous.trimEnd(),block].filter(Boolean).join('\n\n'),summaryUpdatedAt:new Date().toISOString()};
        });
        [profile={}]=await read('profile');
        openSavedSummary();
        $('status').textContent=added?'선택한 방문 내용을 한 장 요약에 추가했습니다.':'같은 방문 내용이 이미 요약에 있습니다.';
      }catch{
        $('error').textContent='방문 내용을 요약에 추가하지 못했습니다.';
        save.disabled=false;
      }
    };
  };
}
