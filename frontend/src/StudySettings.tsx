import type { Settings, Spec } from './indicators'

export function StudySettings({spec,settings,save,close}:{spec:Spec;settings:Settings;save:(s:Settings)=>void;close:()=>void}) {
  return <form className="study-settings" onSubmit={e=>{
    e.preventDefault()
    const data=new FormData(e.currentTarget)
    const fields=Object.fromEntries(spec.fields.map(f=>[f.k,f.opts?String(data.get(f.k)):Number(data.get(f.k))]))
    const lines=Object.fromEntries(spec.lines.map(l=>[l.k,{...l,color:String(data.get('color-'+l.k)),w:Number(data.get('width-'+l.k))}]))
    save({fields,lines})
  }}>
    <strong>{spec.name}</strong><small>{spec.desc}</small>
    {spec.fields.map(f=><label key={f.k}>{f.label}{f.opts?
      <select name={f.k} defaultValue={settings.fields[f.k]}>{f.opts.map(o=><option key={o}>{o}</option>)}</select>:
      <input required type="number" name={f.k} min={f.min} max={f.max} step={f.step} defaultValue={settings.fields[f.k]}/>}</label>)}
    {spec.lines.map(l=><fieldset key={l.k}><legend>{l.label}</legend>
      <label>Color<input type="color" name={'color-'+l.k} defaultValue={settings.lines[l.k].color}/></label>
      <label>Width<input required type="number" min="1" max="5" name={'width-'+l.k} defaultValue={settings.lines[l.k].w}/></label>
    </fieldset>)}
    <button type="submit">Apply</button><button type="button" onClick={close}>Cancel</button>
  </form>
}
