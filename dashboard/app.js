import { DEFAULT_SETTINGS, createDemo, dayKey, hourlySteps, sevenDayTotals, toCsv, validateTelemetry } from './data.js';
import { WatchConnection } from './bluetooth.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const format = value => value == null ? '—' : new Intl.NumberFormat().format(value);
const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const readStorage = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const storedSettings = readStorage('pulse.settings', {});
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const settings = { ...DEFAULT_SETTINGS };
if (Number.isInteger(storedSettings?.stepGoal) && storedSettings.stepGoal >= 100 && storedSettings.stepGoal <= 100000) settings.stepGoal = storedSettings.stepGoal;
for (const key of ['serviceUuid', 'characteristicUuid']) if (uuidPattern.test(storedSettings?.[key])) settings[key] = storedSettings[key];
const storedHistory = readStorage('pulse.readings', []);
let liveHistory = Array.isArray(storedHistory) ? storedHistory.filter(r => r && Number.isFinite(r.timestamp) && r.timestamp <= Date.now() && Date.now() - r.timestamp < 7 * 86400000 && r.source === 'watch' && validateTelemetry(r)).map(r => ({...validateTelemetry(r), timestamp:r.timestamp, source:'watch'})).slice(-4000) : [];
const demo = createDemo();
let mode = liveHistory.length ? 'disconnected' : 'demo';
let current = liveHistory.length ? {hr:null,steps:null,battery:null,...liveHistory.at(-1),...(dayKey(liveHistory.at(-1).timestamp)!==dayKey()?{steps:null}:{})} : { ...demo.current };
let range = 'today';
let view = 'overview';
let lastSeen = 0;
let saveTimer;
let toastTimer;
let chartValues = [];
let chartLabels = [];
let chartPositions = [];
let lastRecorded = 0;
let pendingRecord = null;

function persist(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { toast('Browser storage is unavailable. Export your readings to keep them.'); return false; }
}

const connection = new WatchConnection({ onReading: applyReading, onDisconnect: () => {
  mode = 'disconnected'; flushRecord(); render(); toast('Watch disconnected. Your last readings are saved.');
} });

function toast(message) {
  clearTimeout(toastTimer); $('#toast span').textContent = message; $('#toast').hidden = false;
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 4500);
}

function showView(next, updateHash = true) {
  if (!['overview','activity','device'].includes(next)) next = 'overview';
  view = next;
  for (const name of ['overview','activity','device']) $(`#${name}-view`).hidden = name !== next;
  $$('.primary-nav .nav-item').forEach(button => { button.classList.toggle('active', button.dataset.view === next); if (button.dataset.view === next) button.setAttribute('aria-current','page'); else button.removeAttribute('aria-current'); });
  const labels = {overview:'Overview',activity:'Activity',device:'My device'};
  const titles = {overview:'Your health, in rhythm',activity:'Every moment, a little clearer',device:'Your everyday companion'};
  const descriptions = {overview:'Small steps. Every heartbeat. A clearer picture of your day.',activity:'Follow your readings. Find your own patterns.',device:'Thoughtfully built. Seamlessly connected.'};
  $('#breadcrumb-view').textContent = labels[next];
  $('#page-title').replaceChildren(document.createTextNode(titles[next]), Object.assign(document.createElement('span'), {textContent:'.'}));
  $('#page-description').textContent = descriptions[next];
  if (next === 'activity') renderHistory();
  if (updateHash && location.hash !== `#${next}`) history.replaceState(null, '', `#${next}`);
  window.scrollTo({ top:0, behavior:'instant' });
}

function activeReadings() { return mode === 'demo' ? demo.readings : pendingRecord ? [...liveHistory,pendingRecord] : liveHistory; }
function todayReadings() { return activeReadings().filter(r => dayKey(r.timestamp) === dayKey()); }

function render() {
  const weekly = range === 'week';
  const samples = weekly ? activeReadings() : todayReadings();
  const weekData = mode === 'demo' ? demo.weekly : sevenDayTotals(activeReadings());
  const heart = samples.map(r => r.hr).filter(Number.isInteger);
  const weeklyHeart = mode === 'demo' ? demo.weekly.map(day=>day.hr) : heart;
  const displayedHr = weekly ? weeklyHeart.length ? Math.round(weeklyHeart.reduce((a,b)=>a+b,0)/weeklyHeart.length) : null : current.hr;
  $('#heart-value').textContent = format(displayedHr);
  $('#heart-title').textContent = weekly ? 'Average heart rate' : 'Heart rate';
  $('#heart-caption').textContent = mode === 'demo' ? 'Find your everyday rhythm' : current.hr === null ? 'Waiting for sensor contact' : mode === 'disconnected' ? 'Last received reading' : 'Your rhythm, in real time';
  $('#heart-live-label').innerHTML = `<span class="status-dot ${mode === 'demo' ? 'pink' : mode === 'live' ? 'lime' : 'muted'}"></span> ${mode === 'demo' ? 'SIMULATED DATA' : mode === 'disconnected' ? 'DISCONNECTED' : lastSeen && Date.now()-lastSeen > 15000 ? 'AWAITING DATA' : lastSeen ? 'WATCH DATA' : 'WAITING FOR DATA'}`;
  $('#heart-low').innerHTML = `${format(heart.length ? Math.min(...heart) : null)} <small>bpm</small>`;
  $('#heart-average').innerHTML = `${format(heart.length ? Math.round(heart.reduce((a,b)=>a+b,0)/heart.length) : null)} <small>bpm</small>`;
  $('#heart-high').innerHTML = `${format(heart.length ? Math.max(...heart) : null)} <small>bpm</small>`;
  const steps = weekly ? weekData.some(d => d.steps !== null) ? weekData.reduce((sum,d)=>sum+(d.steps??0),0) : null : current.steps;
  const target = settings.stepGoal * (weekly ? 7 : 1);
  const percent = steps == null ? 0 : Math.round(steps / target * 100);
  $('#steps-title').textContent = weekly ? 'Weekly steps' : 'Daily steps';
  $('#steps-value').textContent = format(steps);
  $('#goal-label').textContent = `of ${format(target)} steps`;
  $('#goal-percent').textContent = steps == null ? 'Waiting for steps' : `${percent}% of ${weekly ? 'weekly' : 'daily'} goal`;
  $('#ring-progress').style.strokeDashoffset = 628.318 * (1 - Math.min(percent,100)/100);
  $('#remaining-steps').textContent = steps == null ? '—' : format(Math.max(0,target-steps));
  $('#step-note').innerHTML = `${percent >= 100 ? 'You made it. Keep going!' : 'Every step counts.'}${icon(percent >= 100 ? 'check' : 'arrow')}`;
  $('#watch-heart-value').textContent = format(current.hr);
  $('#watch-step-value').textContent = format(current.steps);
  $('.watch-art').setAttribute('aria-label',`PULSE One smartwatch illustration showing ${mode === 'demo' ? 'simulated' : 'last received'} readings`);
  $('#watch-ring').style.strokeDashoffset = 264 * (1 - Math.min((current.steps??0)/settings.stepGoal,1));
  $('#battery-value').textContent = current.battery == null ? '—' : `${current.battery}%`;
  $('#battery-fill').style.width = `${current.battery??0}%`;
  $('#battery-caption').textContent = mode === 'demo' ? 'Simulated battery level' : current.battery == null ? 'Waiting for battery data' : mode === 'disconnected' ? 'Last reported battery level' : 'Reported by your watch';
  renderConnection();
  renderHeartChart(weekly, weekData);
  renderActivity(weekly, weekData);
  if (view === 'activity') renderHistory();
}

function renderConnection() {
  const connected = mode === 'live';
  const labels = {demo:'Demo mode',live:'Watch connected',disconnected:'Disconnected'};
  $('#mode-label').textContent = labels[mode];
  $('#mode-pill .status-dot').className = `status-dot${connected ? ' lime' : ''}`;
  $('#sidebar-status').textContent = connected ? 'Bluetooth connected' : mode === 'demo' ? 'Explore demo mode' : 'Saved watch readings';
  $('#sidebar-dot').className = `status-dot ${connected ? 'lime' : 'muted'}`;
  $('#connect-button').classList.toggle('disconnected',connected);
  $('#connect-button span').textContent = connected ? 'Disconnect' : 'Connect watch';
  $('#device-connect').innerHTML = `${icon('bluetooth')}${connected ? 'Disconnect watch' : 'Connect watch'}`;
  $('#device-connection').replaceChildren(Object.assign(document.createElement('span'), {className:`status-dot ${connected ? 'lime' : ''}`}), Object.assign(document.createElement('span'), {textContent:connected ? `${connection.device?.name || 'PULSE One'} · Connected` : mode === 'disconnected' ? 'Watch disconnected' : 'No watch connected'}));
  $('#device-status-tag').innerHTML = `<span class="status-dot ${connected ? 'lime' : ''}"></span> ${connected ? 'Connected over BLE' : mode === 'demo' ? 'Demo preview' : 'Last received data'}`;
  $('#data-note').textContent = mode === 'demo' ? "You're exploring simulated data. Connect your watch to see your own rhythm." : connected ? 'Readings arrive from your watch and stay in this browser.' : 'Watch disconnected. Displaying the last received readings.';
  $('#demo-button').textContent = mode === 'demo' ? 'Demo mode is active' : 'Explore demo mode →';
}

function renderHeartChart(weekly, weekData) {
  const samples = todayReadings().filter(r=>Number.isInteger(r.hr));
  if (weekly) {
    chartValues = weekData.map(d => d.hr);
    chartLabels = weekData.map(d => d.date.toLocaleDateString(undefined,{weekday:'short'}));
  } else {
    chartValues = mode === 'demo' ? [...demo.heart] : samples.map(r=>r.hr);
    chartLabels = mode === 'demo' ? demo.readings.map(r=>new Date(r.timestamp).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'})) : samples.map(r=>new Date(r.timestamp).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'}));
  }
  const timeSpan = samples.length > 1 ? samples.at(-1).timestamp - samples[0].timestamp : 0;
  chartPositions = !weekly && mode !== 'demo' ? samples.map(r=>timeSpan ? (r.timestamp-samples[0].timestamp)/timeSpan : .5) : chartValues.map((_,i)=>chartValues.length>1?i/(chartValues.length-1):.5);
  const values = chartValues.filter(Number.isInteger);
  const min = Math.min(...values,50)-7;
  const max = Math.max(...values,110)+8;
  const x = i => 8 + chartPositions[i]*624;
  const y = value => 126-(value-min)/(max-min)*112;
  let path = ''; let previous = false;
  chartValues.forEach((value,i)=>{if(value == null){previous=false;return;}path+=`${previous?'L':'M'}${x(i).toFixed(2)},${y(value).toFixed(2)} `;previous=true;});
  const segments = [];let segment=[];
  chartValues.forEach((value,i)=>{if(value==null){if(segment.length)segments.push(segment);segment=[];}else segment.push([x(i),y(value)]);});if(segment.length)segments.push(segment);
  const areas=segments.map(s=>`M${s[0][0]},140 L${s.map(p=>p.join(',')).join(' L')} L${s.at(-1)[0]},140Z`).join(' ');
  $('#heart-chart').innerHTML = `<defs><linearGradient id="chart-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b5dc7b" stop-opacity=".16"/><stop offset="1" stop-color="#b5dc7b" stop-opacity="0"/></linearGradient></defs>${[25,65,105].map(n=>`<path d="M0 ${n}H640" class="chart-grid"/>`).join('')}<path d="${areas}" class="chart-area" fill="url(#chart-fill)"/><path d="${path}" class="chart-line"/>${values.length===1?`<circle cx="${x(chartValues.findIndex(Number.isInteger))}" cy="${y(values[0])}" r="4" fill="var(--lime)" stroke="none"/>`:''}${!values.length?'<text x="320" y="75" text-anchor="middle" fill="#828d76" stroke="none" font-size="12">Your heart-rate timeline will appear here</text>':''}`;
  $('#heart-chart').setAttribute('aria-label',`${mode==='demo'?'Simulated':'Watch'} heart-rate ${weekly?'daily averages':'readings'}. ${values.length} samples.`);
  const axis = weekly ? chartLabels : mode === 'demo' ? ['00:00','04:00','08:00','12:00','16:00','20:00','23:59'] : samples.length ? [chartLabels[0], ...(samples.length>1?[chartLabels.at(-1)]:[])] : ['No readings yet'];
  $('#heart-times').replaceChildren(...axis.map(value=>Object.assign(document.createElement('span'),{textContent:value})));
}

function renderActivity(weekly, weekData) {
  const values = weekly ? weekData.map(d=>d.steps) : mode==='demo'?demo.hourly:hourlySteps(activeReadings());
  const max = Math.max(...values.map(v=>v??0),1);
  const labels = weekly ? weekData.map(d=>d.date.toLocaleDateString(undefined,{weekday:'short'})) : values.map((_,i)=>`${i%12||12} ${i<12?'AM':'PM'}`);
  $('#activity-title').textContent = weekly ? 'Your week in motion' : 'A day in motion';
  $('#activity-subtitle').textContent = weekly ? 'Daily step totals over the past 7 days' : mode === 'demo' ? 'Your steps, hour by hour' : 'Steps observed while your watch is connected';
  $('#activity-chart').setAttribute('aria-label',`${mode === 'demo' ? 'Simulated' : 'Watch'} ${weekly ? 'daily' : 'hourly'} step counts`);
  $('#activity-chart').innerHTML = values.map((value,i)=>{const height=Math.max(3,(value??0)/max*100);return `<div class="bar-column" style="--bar-height:${height}%"><button class="activity-bar ${value===max?'high':value>max*.4?'mid':''}" style="height:${height}%" aria-label="${labels[i]}: ${format(value)} steps"><span class="bar-tooltip">${labels[i]} · ${format(value)} steps</span></button></div>`;}).join('');
  const axes = weekly ? labels : ['12 AM','4 AM','8 AM','12 PM','4 PM','8 PM'];
  $('#activity-axis').replaceChildren(...axes.map(value=>Object.assign(document.createElement('span'),{textContent:value})));
  const busiest = values.indexOf(Math.max(...values.map(v=>v??0)));
  const insight = $('#activity-insight');
  if (!values.some(v=>v>0)) insight.textContent = weekly ? 'Your activity will build up as your watch sends readings.' : 'Keep your watch connected to build your hourly activity picture.';
  else if (weekly) insight.innerHTML = `<strong>${labels[busiest]}</strong> was your most active day, with <strong>${format(values[busiest])} steps.</strong>`;
  else insight.innerHTML = `Your busiest hour was <strong>${labels[busiest]}–${(busiest+1)%12||12} ${busiest+1<12?'AM':'PM'}.</strong> Keep that momentum.`;
}

function renderHistory() {
  const readings = activeReadings();
  const hr = readings.map(r=>r.hr).filter(Number.isInteger);
  $('#history-description').textContent = mode === 'demo' ? 'Simulated readings — explore what your watch can show you.' : `${format(readings.length)} saved readings from your watch.`;
  $('#history-summary').innerHTML = `<div><span>Readings</span><strong>${format(readings.length)}</strong></div><div><span>Average heart rate</span><strong>${format(hr.length?Math.round(hr.reduce((a,b)=>a+b,0)/hr.length):null)} <small>bpm</small></strong></div><div><span>Data source</span><strong>${mode==='demo'?'Demo':'Watch'}</strong></div>`;
  $('#history-body').innerHTML = readings.slice(-100).reverse().map(r=>`<tr><td>${new Date(r.timestamp).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'})}</td><td>${format(r.hr)} <small>bpm</small></td><td>${format(r.steps)}</td><td>${r.battery==null?'—':r.battery+'%'}</td><td>${r.source==='demo'?'Simulated':'Bluetooth'}</td></tr>`).join('') || '<tr><td colspan="5">No readings yet. Connect your watch to start your history.</td></tr>';
}

function applyReading(patch) {
  if (mode !== 'live') return;
  if (lastSeen && dayKey(lastSeen)!==dayKey()) current.steps=null;
  current = {...current,...patch}; lastSeen=Date.now();
  pendingRecord={ ...current, timestamp:lastSeen,source:'watch' };
  // Persist a snapshot at most every 15 seconds, including the latest snapshot on disconnect.
  if (lastSeen-lastRecorded>=15000) flushRecord();
  else if(!saveTimer) saveTimer=setTimeout(flushRecord,15000-(lastSeen-lastRecorded));
  render();
}

function flushRecord() {
  clearTimeout(saveTimer);saveTimer=null;
  if(!pendingRecord)return;
  liveHistory.push(pendingRecord);lastRecorded=pendingRecord.timestamp;pendingRecord=null;
  liveHistory=liveHistory.filter(r=>Date.now()-r.timestamp<7*86400000).slice(-4000);
  persist('pulse.readings',liveHistory);
}

function openConnection() {
  if(mode==='live'){connection.disconnect();mode='disconnected';flushRecord();render();toast('Watch disconnected. Your readings are saved.');return;}
  $('#connection-message').textContent=''; $('#connect-dialog').showModal();
}

$('#pair-button').addEventListener('click',async()=>{
  const button=$('#pair-button');button.disabled=true;button.innerHTML=`${icon('bluetooth')} Looking for your watch…`;
  $('#connection-message').textContent='Choose your watch in the Bluetooth picker to continue.';
  try {
    const result=await connection.connect(settings);
    mode='live';current={hr:null,steps:null,battery:null};lastSeen=0;lastRecorded=0;pendingRecord=null;range='today';
    $$('[data-range]').forEach(button=>{button.classList.toggle('selected',button.dataset.range===range);button.setAttribute('aria-pressed',String(button.dataset.range===range));});
    if(Object.keys(result.initial).length)applyReading(result.initial);else render();
    $('#connect-dialog').close();toast(`Connected to ${result.name}. Your watch is in sync.`);
  }catch(error){$('#connection-message').textContent=error.name==='NotFoundError'?'No watch selected. You can try again whenever you’re ready.':error.message||'Could not connect. Keep the watch nearby and try again.';}
  finally{button.disabled=false;button.innerHTML=`${icon('bluetooth')} Find my watch`;}
});

function openSettings(focusGoal=false){$('#step-goal').value=settings.stepGoal;$('#service-uuid').value=settings.serviceUuid;$('#characteristic-uuid').value=settings.characteristicUuid;$('#settings-dialog').showModal();if(focusGoal)$('#step-goal').select();}
$('#settings-form').addEventListener('submit',event=>{event.preventDefault();const next={stepGoal:Number($('#step-goal').value),serviceUuid:$('#service-uuid').value.trim().toLowerCase(),characteristicUuid:$('#characteristic-uuid').value.trim().toLowerCase()};const changed=next.serviceUuid!==settings.serviceUuid||next.characteristicUuid!==settings.characteristicUuid;Object.assign(settings,next);persist('pulse.settings',settings);$('#settings-dialog').close();render();toast(changed&&mode==='live'?'Preferences saved. Reconnect your watch to use the new UUIDs.':'Preferences saved. A goal that moves with you.');});
$('#settings-button').addEventListener('click',()=>openSettings());$('#edit-goal').addEventListener('click',()=>openSettings(true));
$('#connect-button').addEventListener('click',openConnection);$('#device-connect').addEventListener('click',openConnection);
$$('[data-close]').forEach(button=>button.addEventListener('click',()=>button.closest('dialog').close()));
$$('dialog').forEach(dialog=>dialog.addEventListener('click',event=>{const rect=dialog.getBoundingClientRect();if(event.target===dialog&&(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)&&!$('#pair-button').disabled)dialog.close();}));
$$('[data-view]').forEach(button=>button.addEventListener('click',()=>showView(button.dataset.view)));
$$('[data-open-device]').forEach(button=>button.addEventListener('click',()=>showView('device')));
window.addEventListener('hashchange',()=>showView(location.hash.slice(1),false));
$$('[data-range]').forEach(button=>button.addEventListener('click',()=>{range=button.dataset.range;$$('[data-range]').forEach(item=>{item.classList.toggle('selected',item===button);item.setAttribute('aria-pressed',String(item===button));});render();}));
$('#demo-button').addEventListener('click',()=>{if(mode!=='demo'){connection.disconnect();flushRecord();mode='demo';current={...demo.current};lastSeen=0;render();toast('Demo mode is active. All displayed readings are simulated.');}showView('overview');});

function exportData(){flushRecord();const readings=activeReadings();if(!readings.length){toast('Connect your watch to collect readings before exporting.');return;}const url=URL.createObjectURL(new Blob([toCsv(readings)],{type:'text/csv;charset=utf-8'}));const anchor=document.createElement('a');anchor.href=url;anchor.download=`pulse-${mode==='demo'?'demo':'watch'}-${dayKey()}.csv`;document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);toast(`${mode==='demo'?'Simulated':'Watch'} readings exported as CSV.`);}
$('#export-button').addEventListener('click',exportData);$('#history-export').addEventListener('click',exportData);
$('#heart-chart-wrap').addEventListener('pointermove',event=>{if(!chartValues.length)return;const rect=event.currentTarget.getBoundingClientRect();const proportion=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width));const index=chartPositions.reduce((closest,position,i)=>Math.abs(position-proportion)<Math.abs(chartPositions[closest]-proportion)?i:closest,0);const tooltip=$('#heart-tooltip');tooltip.textContent=`${chartLabels[index]} · ${format(chartValues[index])} bpm`;tooltip.hidden=false;tooltip.style.left=`${Math.max(0,Math.min(rect.width-130,event.clientX-rect.left-45))}px`;});
$('#heart-chart-wrap').addEventListener('pointerleave',()=>{$('#heart-tooltip').hidden=true;});

function updateClock(){const date=new Date();$('#today-label').textContent=date.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric',year:'numeric'});$('#watch-time').textContent=date.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit',hour12:false});$('#watch-date').textContent=date.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'}).toUpperCase();if(mode==='live'&&lastSeen&&Date.now()-lastSeen>15000)$('#heart-live-label').innerHTML='<span class="status-dot muted"></span> AWAITING DATA';}
setInterval(updateClock,1000);updateClock();
window.addEventListener('pagehide',flushRecord);
document.addEventListener('visibilitychange',()=>{if(document.hidden)flushRecord();});
render();showView(location.hash.slice(1)||'overview',false);
