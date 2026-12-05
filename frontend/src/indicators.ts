import type { Bar } from './chartData'
type Field = {k:string; label:string; v:number|string; min?:number; max?:number; step?:number; opts?:string[]}
type Line = {k:string; label:string; color:string; w:number}
export type Spec = {id:string; name:string; desc:string; group:string; fields:Field[]; lines:Line[]}
export type Settings = {fields:Record<string,number|string>; lines:Record<string,Line>}
export type Preferences = Record<string,Settings>
export function defaults(s:Spec):Settings {
  return {fields:Object.fromEntries(s.fields.map(f=>[f.k,f.v])),lines:Object.fromEntries(s.lines.map(l=>[l.k,{...l}]))}
}
const AP = ['Close','Open','High','Low','Median','Typical'];
const f = (k:string,label:string,v:number,min:number,max:number,step:number) => ({k,label,v,min,max,step});
const ap = (v='Close') => ({k:'ap',label:'Applied price',v,opts:AP});
const ln = (k:string,label:string,color:string,w=1) => ({k,label,color,w});
const ma = (id:string,name:string,desc:string) => ({id,name,group:'Trend',desc,fields:[f('period','Period',14,1,200,1),f('shift','Shift',0,-50,50,1),ap()],lines:[ln('line','Line','#0d8cff')]});
export const specs: Spec[] = [
 ma('sma','SMA','Simple moving average'), ma('ema','EMA','Exponential moving average'), ma('wma','WMA','Weighted moving average'),
 {id:'bb',name:'Bollinger Bands',group:'Trend',desc:'Volatility bands around a moving average',
  fields:[f('period','Period',20,1,200,1),f('dev','Deviation',2,0.1,10,0.1),f('shift','Shift',0,-50,50,1),ap()],
  lines:[ln('upper','Upper band','#e09600'),ln('middle','Middle line','#0d8cff'),ln('lower','Lower band','#e09600')]},
 {id:'sar',name:'Parabolic SAR',group:'Trend',desc:'Trend direction and reversal dots',
  fields:[f('step','Step',0.02,0.01,1,0.01),f('max','Maximum',0.2,0.01,1,0.01)],lines:[ln('dots','Dots','#e0cc00',2)]},
 {id:'alligator',name:'Alligator',group:'Trend',desc:'Three smoothed lines that show trend phases',
  fields:[f('jawsP','Jaws Period',13,1,200,1),f('jawsS','Jaws Shift',8,0,50,1),f('teethP','Teeth Period',8,1,200,1),f('teethS','Teeth Shift',5,0,50,1),f('lipsP','Lips Period',5,1,200,1),f('lipsS','Lips Shift',3,0,50,1)],
  lines:[ln('lips','lips','#33cc00'),ln('teeth','teeth','#d43a3a'),ln('jaws','jaws','#0d8cff')]},
 {id:'ichimoku',name:'Ichimoku Cloud',group:'Trend',desc:'Support, resistance and momentum cloud',
  fields:[f('tenkan','Tenkan-sen',9,1,100,1),f('kijun','Kijun-sen',26,1,200,1),f('senkou','Senkou Span B',52,1,300,1),f('disp','Displacement',26,0,100,1)],
  lines:[ln('tenkan','Tenkan-sen','#0d8cff'),ln('kijun','Kijun-sen','#d43a3a'),ln('spanA','Senkou Span A','#33cc00'),ln('spanB','Senkou Span B','#e09600'),ln('chikou','Chikou Span','#b05cff')]},
 {id:'env',name:'Envelopes',group:'Trend',desc:'Fixed percentage bands around a moving average',
  fields:[f('period','Period',14,1,200,1),f('dev','Deviation %',0.1,0.01,10,0.01),f('shift','Shift',0,-50,50,1),ap()],
  lines:[ln('upper','Upper band','#e09600'),ln('lower','Lower band','#e09600')]},
 {id:'rsi',name:'RSI',group:'Oscillators',desc:'Relative strength index',
  fields:[f('period','Period',14,1,200,1),f('ob','Overbought level',70,50,100,1),f('os','Oversold level',30,0,50,1),ap()],lines:[ln('rsi','RSI','#b05cff')]},
 {id:'macd',name:'MACD',group:'Oscillators',desc:'Moving average convergence divergence',
  fields:[f('fast','Fast EMA',12,1,200,1),f('slow','Slow EMA',26,1,300,1),f('signal','Signal SMA',9,1,100,1),ap()],
  lines:[ln('macd','MACD line','#0d8cff'),ln('signal','Signal line','#e09600'),ln('histUp','Histogram up','#33cc00'),ln('histDown','Histogram down','#d43a3a')]},
 {id:'stoch',name:'Stochastic',group:'Oscillators',desc:'Close price versus recent range',
  fields:[f('k','%K Period',14,1,200,1),f('d','%D Period',3,1,100,1),f('slow','Slowing',3,1,100,1),f('ob','Overbought level',80,50,100,1),f('os','Oversold level',20,0,50,1)],
  lines:[ln('k','%K line','#0d8cff'),ln('d','%D line','#e09600')]},
 {id:'cci',name:'CCI',group:'Oscillators',desc:'Commodity channel index',
  fields:[f('period','Period',20,1,200,1),f('up','Upper level',100,0,500,10),f('lo','Lower level',-100,-500,0,10),ap('Typical')],lines:[ln('cci','CCI','#00e0d8')]},
 {id:'willr',name:'Williams %R',group:'Oscillators',desc:'Overbought and oversold momentum',
  fields:[f('period','Period',14,1,200,1),f('ob','Overbought level',-20,-50,0,1),f('os','Oversold level',-80,-100,-50,1)],lines:[ln('wr','%R','#d44fc8')]},
 {id:'mom',name:'Momentum',group:'Oscillators',desc:'Price change over a number of bars',
  fields:[f('period','Period',10,1,200,1),ap()],lines:[ln('mom','Momentum','#e0cc00')]},
 {id:'roc',name:'Rate of Change',group:'Oscillators',desc:'Percentage price change',
  fields:[f('period','Period',12,1,200,1),ap()],lines:[ln('roc','ROC','#5e72ff')]},
 {id:'atr',name:'ATR',group:'Oscillators',desc:'Average true range (volatility)',
  fields:[f('period','Period',14,1,200,1)],lines:[ln('atr','ATR','#e05206')]},
 {id:'adx',name:'ADX',group:'Oscillators',desc:'Average directional index (trend strength)',
  fields:[f('period','Period',14,1,200,1),f('level','Trend level',25,1,100,1)],
  lines:[ln('adx','ADX','#e0cc00'),ln('plus','+DI','#33cc00'),ln('minus','-DI','#d43a3a')]}
];
export function study(spec:Spec, settings:Settings, bars:Bar[], ms:number) {
  const n=(key:string)=>Number(settings.fields[key])
  const result:Record<string,number[][]>={}
  const values=bars.map(b=>{
    switch(settings.fields.ap){
      case 'Open':return b.o
      case 'High':return b.h
      case 'Low':return b.l
      case 'Median':return (b.h+b.l)/2
      case 'Typical':return (b.h+b.l+b.c)/3
      default:return b.c
    }
  })
  const state:Record<string,number>={}
  const avg=(a:number[])=>a.reduce((s,x)=>s+x,0)/a.length
  const smooth=(key:string,x:number,alpha:number)=>state[key]=(state[key]??x)+alpha*(x-(state[key]??x))
  const rawK:number[]=[], slowK:number[]=[], macds:number[]=[]
  let rising=true, extreme=0, sar=0, acceleration=0
  for(let i=0;i<bars.length;i++){
    const b=bars[i], prev=bars[i-1]??b, x=values[i], change=x-(values[i-1]??x)
    const p=n('period')
    const window=(period:number)=>values.slice(Math.max(0,i-period+1),i+1)
    const range=(period:number)=>{
      let high=-Infinity,low=Infinity
      for(let j=Math.max(0,i-period+1);j<=i;j++){high=Math.max(high,bars[j].h);low=Math.min(low,bars[j].l)}
      return {high,low,mid:(high+low)/2}
    }
    const emit=(key:string,y:number,shift=0)=>{(result[spec.id+'.'+key]??=[]).push([b.t+shift*ms,y])}
    const tr=Math.max(b.h-b.l,Math.abs(b.h-prev.c),Math.abs(b.l-prev.c))
    switch(spec.id){
      case 'sma':case 'ema':case 'wma':case 'env':case 'bb': {
        const a=window(p), mean=avg(a), shift=n('shift')
        if(spec.id==='ema')emit('line',smooth('ema',x,2/(p+1)),shift)
        else if(spec.id==='wma')emit('line',a.reduce((s,v,j)=>s+v*(j+1),0)/(a.length*(a.length+1)/2),shift)
        else if(spec.id==='sma')emit('line',mean,shift)
        else {
          const width=spec.id==='bb'?Math.sqrt(avg(a.map(v=>(v-mean)**2)))*n('dev'):mean*n('dev')/100
          emit('upper',mean+width,shift);emit('lower',mean-width,shift)
          if(spec.id==='bb')emit('middle',mean,shift)
        }
        break
      }
      case 'sar': {
        if(!i){sar=b.l;extreme=b.h;acceleration=n('step')}
        else {
          const prior=bars[Math.max(0,i-2)]
          sar+=acceleration*(extreme-sar)
          sar=rising?Math.min(sar,prev.l,prior.l):Math.max(sar,prev.h,prior.h)
          if(rising?b.l<sar:b.h>sar){rising=!rising;sar=extreme;extreme=rising?b.h:b.l;acceleration=n('step')}
          else if(rising?b.h>extreme:b.l<extreme){extreme=rising?b.h:b.l;acceleration=Math.min(n('max'),acceleration+n('step'))}
        }
        emit('dots',sar);break
      }
      case 'alligator':
        for(const key of ['jaws','teeth','lips'])emit(key,smooth(key,(b.h+b.l)/2,1/Math.min(i+1,n(key+'P'))),n(key+'S'))
        break
      case 'ichimoku': {
        const tenkan=range(n('tenkan')).mid,kijun=range(n('kijun')).mid
        emit('tenkan',tenkan);emit('kijun',kijun);emit('spanA',(tenkan+kijun)/2,n('disp'));emit('spanB',range(n('senkou')).mid,n('disp'));emit('chikou',x,-n('disp'));break
      }
      case 'rsi': {
        const gain=smooth('gain',Math.max(0,change),1/Math.min(i+1,p)),loss=smooth('loss',Math.max(0,-change),1/Math.min(i+1,p))
        emit('rsi',gain+loss?100*gain/(gain+loss):50);break
      }
      case 'macd': {
        const m=smooth('fast',x,2/(n('fast')+1))-smooth('slow',x,2/(n('slow')+1))
        macds.push(m);const sig=avg(macds.slice(-n('signal')))
        emit('macd',m);emit('signal',sig);emit('histUp',Math.max(0,m-sig));emit('histDown',Math.min(0,m-sig));break
      }
      case 'stoch':case 'willr': {
        const {high,low}=range(spec.id==='stoch'?n('k'):p)
        const k=high>low?100*(x-low)/(high-low):50
        if(spec.id==='willr')emit('wr',k-100)
        else {rawK.push(k);slowK.push(avg(rawK.slice(-n('slow'))));emit('k',slowK[i]);emit('d',avg(slowK.slice(-n('d'))))}
        break
      }
      case 'cci': {
        const a=window(p),mean=avg(a),dev=avg(a.map(v=>Math.abs(v-mean)))
        emit('cci',dev?(x-mean)/(.015*dev):0);break
      }
      case 'roc':case 'mom': {
        if(i>=p){const base=values[i-p];emit(spec.id,spec.id==='mom'?x-base:base?100*(x-base)/base:0)}
        break
      }
      case 'atr':case 'adx': {
        const alpha=1/Math.min(i+1,p),atr=smooth('atr',tr,alpha)
        if(spec.id==='atr'){emit('atr',atr);break}
        const up=b.h-prev.h,down=prev.l-b.l
        const plus=100*smooth('plus',up>down&&up>0?up:0,alpha)/(atr||1)
        const minus=100*smooth('minus',down>up&&down>0?down:0,alpha)/(atr||1)
        emit('plus',plus);emit('minus',minus);emit('adx',smooth('adx',100*Math.abs(plus-minus)/(plus+minus||1),alpha));break
      }
    }
  }
  return result
}
