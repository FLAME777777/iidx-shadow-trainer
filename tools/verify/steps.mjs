/** 画面の中で使う、コントローラーの操作と、場所の見分け方。`app.run(STEPS + 手順)` の形で使う */
export const STEPS = `const all=q=>[...document.querySelectorAll(q)];
const until=async(f,ms=15000)=>{const end=performance.now()+ms;while(performance.now()<end){const v=await f();if(v)return v;await sleep(20)}throw new Error('こない: '+f)};
window.held??={};window.axis??=0;
/* 押しているボタンを、渡したものだけにする。8 は START、9 は SELECT */
const pad=async(...on)=>{const {nowSec}=await invoke('clock');for(let button=0;button<12;button++)if(on.includes(button)!==!!held[button]){held[button]=on.includes(button);NATIVE({kind:'button',button,down:held[button],atSec:nowSec})}await sleep(90)};
/* 鍵盤は 1〜7 で数える。withs は、押したままのボタン */
const key=async(n,...withs)=>{await pad(...withs,n-1);await pad(...withs)};
/* 下へ n 本。1本は3目盛り */
const turn=async(n)=>{for(let i=0;i<Math.abs(n);i++){for(let k=0;k<3;k++){axis-=Math.sign(n)/127;const {nowSec}=await invoke('clock');NATIVE({kind:'axis',axis:0,value:axis,atSec:nowSec});await sleep(25)}}await sleep(120)};
const plug=async(name='PHOENIXWAN 検証')=>{NATIVE({kind:'pad',name,buttons:12,axes:1,atSec:0});NATIVE({kind:'axis',axis:0,value:axis,atSec:0});await sleep(250)};
const line=s=>s?.replace(/\\s+/g,' ').trim();
const at=()=>line(document.querySelector('.wheel-item.current')?.innerText);
const find=async t=>{for(let i=0;i<60&&!at()?.includes(t);i++)await turn(1);if(!at()?.includes(t))throw new Error('帯がない '+t+' / '+at());return at()};
const state=()=>all('.workspace').at(-1)?.dataset.state;const playing=()=>state()==='playing';const waiting=()=>state()==='pausing';
const option=()=>document.querySelector('.option-menu h1')?.innerText;
const saved=async()=>{const s=await invoke('settings_load');return JSON.parse(s[Object.keys(s).find(k=>k.endsWith('play-settings-v1'))])};
const click=t=>{const b=all('button').filter(b=>b.offsetParent&&b.innerText.trim().startsWith(t)).at(-1);b?.click();return !!b};
const menuAt=()=>line(document.querySelector('.mode-list .current')?.innerText);
/* タイトルまで戻る */
const home=async()=>{for(let i=0;i<12&&!document.querySelector('.title-start');i++){await key(2);await sleep(150)}if(!document.querySelector('.title-start'))throw new Error('タイトルに戻れない')};
/* タイトルから、名前の順に開く */
const open=async(...names)=>{await home();await key(1);for(const n of names){await until(menuAt);for(let i=0;i<12&&menuAt()!==n;i++)await turn(1);if(menuAt()!==n)throw new Error('項目がない '+n);await key(1);await sleep(250)}};
const rowAt=()=>document.querySelector('.row-menu .current')?.dataset.row;
const row=async k=>{for(let i=0;i<30&&rowAt()!==k;i++)await turn(1);if(rowAt()!==k)throw new Error('行がない '+k+' / '+rowAt())};
/* 自動生成の、始める前の画面まで進む */
const training=async()=>{await open('トレーニング','自動生成');await row('start');await key(1);await until(()=>state()==='ready');await sleep(400)};
const abort=async()=>{await pad(8,9);await until(()=>document.querySelector('.result-page'),8000);await pad();await sleep(1100)};
`;
