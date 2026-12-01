import {useEffect,useRef,useState} from 'react'
import {parseUsernameList} from '@/lib/usernameList'
import {Button} from './Button'
import {FormField} from './Controls'

export function ExactUsernameFilter({values,onChange,max=100,autoApply=false}:{values:string[];onChange:(values:string[])=>void;max?:number;/** Automatically debounce-apply valid lists without an explicit Apply button (RC-BUG-13). */autoApply?:boolean}){
 const [draft,setDraft]=useState(values.join('\n')),[error,setError]=useState('')
 const selected=values.join('\n')
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null)
 useEffect(()=>{setDraft(selected);setError('')},[selected])
 useEffect(()=>()=>{if(timer.current)clearTimeout(timer.current)},[])
 const commit=(raw:string)=>{
  const next=parseUsernameList(raw)
  if(next.length>max){setError(`Select at most ${max} exact usernames.`);return}
  setError('')
  if(next.join('\n')!==selected)onChange(next)
 }
 return <FormField label="Exact usernames" description={`Exact SAP account names; one per line or separated by commas, semicolons or whitespace. At most ${max}. General search remains separate.`}>
  <textarea className="ui-control min-h-20" aria-label="Exact usernames" value={draft} maxLength={50000} onChange={event=>{
   const raw=event.target.value
   setDraft(raw);setError('')
   if(autoApply){
    if(timer.current)clearTimeout(timer.current)
    timer.current=setTimeout(()=>commit(raw),350)
   }
  }}/>
  <div className="flex flex-wrap gap-2">
   {!autoApply&&<Button size="compact" onClick={()=>commit(draft)}>Apply exact usernames</Button>}
   <Button size="compact" variant="ghost" disabled={!draft&&!values.length} onClick={()=>{if(timer.current)clearTimeout(timer.current);setDraft('');setError('');onChange([])}}>Clear exact usernames</Button>
  </div>
  {!!values.length&&<p role="status" className="ui-description">{values.length} exact usernames selected</p>}{error&&<p role="alert">{error}</p>}
 </FormField>
}
