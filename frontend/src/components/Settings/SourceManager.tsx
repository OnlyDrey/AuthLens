import {useEffect,useRef,useState,type Ref,type RefObject} from 'react'
import {useQuery} from '@tanstack/react-query'
import {RefreshCw,Eye,FileDiff,Info,Loader2,Trash2,FileSpreadsheet,Activity,Wrench,Settings2} from 'lucide-react'
import {apiRequest} from '@/api/client'
import type {Configuration,ImportProfile} from '@/api/configuration'
import {heldImport,type CSVSource,type HeldImport,type SourceActivation} from '@/api/sources'
import {useApplicationData} from '@/state/ApplicationData'
import {Button} from '@/components/Shared/Button'
import {Dialog} from '@/components/Shared/Dialog'
import {InfoTip} from '@/components/Shared/InfoTip'
import {DataTable} from '@/components/Shared/Presentation'
import {RefreshReportDialog,type RefreshSummary} from '@/components/Shared/RefreshReport'
import {Pagination} from '@/components/Access/Shared'
import {SourceFileField} from './ImportControls'
import {BrowserSourceUpload} from './BrowserSourceUpload'
import {SodSourceInspection} from './SodSourceInspection'
import {SourceMode} from './SourceMode'
import {SourceDetailsDialog,SourceHealthSummary,useSourceEvidence} from './SourceStatus'
import {DirectoryPreview} from './DirectoryPreview'
import {ServerFileSource} from './ServerFileSource'

const names:Record<CSVSource,string>={roles:'Role Catalogue',role_suffixes:'Role Suffixes',role_tcodes:'Role Transactions',users:'User Access',employees:'Employee Directory',sod:'SoD Matrix'}
const extractMeta:Record<CSVSource,{file:string;summary:string}>={
 roles:{file:'sap_role_catalog.csv (Q03)',summary:'Composite-to-child role structure and EFFECTIVE_ROLE mapping. Pair with Role Transactions for T-codes.'},
 role_suffixes:{file:'sap_role_suffix.csv (Q04)',summary:'Full SAP role names, organizational suffixes, and parent roles (used for Access Package validation, Role Details, and non-composite T-code joins).'},
 role_tcodes:{file:'sap_role_tcode.csv (Q05)',summary:'Transaction codes (TCODE, TTEXT) per EFFECTIVE_ROLE. Required for Role Lookup T-codes, User transaction filters, and SoD evaluation.'},
 users:{file:'sap_user_role.csv (Q02)',summary:'SAP user-to-role assignments, validity windows, lock status (USER_LOCK_RAW), and composite inheritance flag (COL_FLAG).'},
 employees:{file:'Active Directory CSV',summary:'Employee Directory export for identity matching, department/manager filters, and position-change review.'},
 sod:{file:'sap_sod_risk_tcode.csv (Q01)',summary:'SoD risk definitions (RISK_TYPE, RISK_TEXT), activity slots, and transaction mappings.'},
}
export function SourceManager({source,draft,onMode,onActivated,onClear,onFeatures,inputRef,onCandidate,candidatePath}:{
 source:CSVSource;draft:Configuration;onMode:(mode:'static'|'dynamic')=>void;onActivated:(result:SourceActivation)=>void;
 onClear:()=>Promise<void>;onFeatures:()=>void;onCandidate:(path:string)=>void;candidatePath?:string;inputRef?:Ref<HTMLInputElement>
}) {
 const savedPath=source==='roles'?draft.data_csv_path:source==='role_suffixes'?draft.role_suffix_csv_path||'':source==='role_tcodes'?draft.role_tcode_csv_path||'':source==='users'?draft.user_csv_path:source==='sod'?draft.sod_csv_path||'':draft.employee_csv_path||''
 const [path,setPath]=useState(candidatePath??savedPath),[pending,setPending]=useState(false),[feedback,setFeedback]=useState(''),[error,setError]=useState('')
 const [held,setHeld]=useState<{detail:HeldImport;path:string;mode:'static'|'dynamic';file?:File;hash?:string}|null>(null)
 const [preview,setPreview]=useState(false),[technical,setTechnical]=useState(false),[changes,setChanges]=useState(false),[hint,setHint]=useState('')
 const runtime=useQuery({queryKey:['runtime-capabilities'],queryFn:()=>apiRequest<{deployment_mode:string;browser_upload:boolean}>('/api/runtime'),staleTime:Infinity})
 const browser=!!runtime.data?.browser_upload
 const server=runtime.data?.deployment_mode==='server'
 // WP33 (FILE-002): where the file comes from is independent of how the source is kept up to date. A configured host path (local or network)
 // opens on "File on the AuthLens host"; managed upload copies (hash-prefixed names) and new sources open on "Upload from this device".
 const uploadCopy=!!savedPath&&/^[a-f0-9]{32}-/.test(savedPath.split(/[\\/]/).pop()||'')
 const configuredKind=():'upload'|'host'=>savedPath&&!uploadCopy?'host':'upload'
 const [sourceKind,setSourceKind]=useState<'upload'|'host'>(configuredKind)
 useEffect(()=>{setSourceKind(configuredKind())},[source]) // eslint-disable-line react-hooks/exhaustive-deps
 const uploadInput=useRef<HTMLInputElement>(null)
 const lastAttempt=useRef(savedPath),mounted=useRef(true)
 const {loading,activateSource,importPhase,report}=useApplicationData(),evidence=useSourceEvidence(source),tcodeEvidence=useSourceEvidence('role_tcodes',source==='roles')
 const history=useQuery({queryKey:['refresh-history'],queryFn:()=>apiRequest<{items:(Omit<RefreshSummary,'sources'>&{sources?:RefreshSummary['sources']})[]}>('/api/data-sources/history')})
 const latest=report?.id?report:history.data?.items[0]?{...history.data.items[0],sources:history.data.items[0].sources||[]}:null
 const busy=pending||loading,mode=draft.source_modes?.[source]||(source==='employees'||source==='sod'?'static':'dynamic')
 // The mode as last saved (per settings revision), so a pending mode change can be explained before it is saved.
 const [savedMode,setSavedMode]=useState(mode)
 useEffect(()=>{setSavedMode(mode)},[draft.revision,source]) // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{setPath(candidatePath??savedPath);lastAttempt.current=candidatePath??savedPath},[candidatePath,savedPath,source])
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[])
 const profile:ImportProfile|undefined=source==='roles'?draft.import_profiles.find(p=>p.id===draft.active_import):source==='role_suffixes'?draft.role_suffix_import:source==='role_tcodes'?draft.role_tcode_import:source==='users'?draft.user_import_profiles.find(p=>p.id===draft.active_user_import):source==='sod'?draft.sod_import:undefined
 const activate=async(selected:string,selectedMode=mode,file?:File,confirm=false,validatedHash?:string)=>{
  const chosen=selected.trim();if(!chosen&&!evidence.source?.configured)return
  lastAttempt.current=chosen;setPath(chosen);onCandidate(chosen);setError('');setFeedback('');setPending(true)
  try{
   const result=await activateSource(source,{path:chosen,mode:selectedMode,revision:draft.revision,profile,...(!chosen?{use_configured_source:true}:{}),...(confirm?{confirm_anomalies:true}:{}),...(validatedHash?{validated_sha256:validatedHash}:{})},file)
   setHeld(null)
   // The Settings owner remains mounted when source tabs change; rebase there.
   onActivated(result)
   if(mounted.current){const change=result.refresh.sources.find(row=>row.source===source);setFeedback(`Completed · ${result.records.toLocaleString()} source records from ${result.file_name||chosen.split(/[\\/]/).pop()} · ${change?.added||0} added, ${change?.removed||0} removed, ${change?.modified||0} modified.`)}
  }catch(cause){const suspicious=heldImport(cause);if(suspicious&&mounted.current){setHeld({detail:suspicious,path:chosen,mode:selectedMode,file,hash:validatedHash});return}
   if(mounted.current){setError(cause instanceof Error?cause.message:'CSV activation failed.')}if(file)throw cause}  // the attempted path stays in the field for correction or column mapping; the configured file and its data are never replaced by a failed attempt
  finally{if(mounted.current)setPending(false)}
 }
 const browse=()=>{
   setError('');setHint('')
   if(uploadInput.current)uploadInput.current.click()
   else{(inputRef as RefObject<HTMLInputElement>|undefined)?.current?.focus();setHint('Enter the absolute path of a CSV file this application can read and press Enter; the current file stays active until it validates.')}
  }
 return <section className="space-y-4" aria-label={`${names[source]} source management`}>
  {held&&<Dialog title="Confirm a much smaller import" onClose={()=>setHeld(null)} footer={<><Button onClick={()=>setHeld(null)}>Keep current data</Button><Button variant="primary" loading={pending} onClick={()=>void activate(held.path,held.mode,held.file,true,held.hash).catch(()=>undefined)}>Import anyway</Button></>}>
   <div className="grid gap-3">
    <p>The new file is valid but differs sharply from the active {names[source]} data, which stays active until you confirm. If the export is incomplete, keep the current data and export again.</p>
    <ul aria-label="Triggered checks" className="list-disc pl-5">{held.detail.anomalies.map(item=><li key={item.message}>{item.message}</li>)}</ul>
    <DataTable caption="Active and new counts" density="compact"><thead><tr><th>Measure</th><th>Active</th><th>New file</th></tr></thead><tbody>{Object.keys(held.detail.old).map(key=><tr key={key}><td>{key}</td><td>{held.detail.old[key].toLocaleString()}</td><td>{(held.detail.new[key]??0).toLocaleString()}</td></tr>)}</tbody></DataTable>
    <p className="ui-description">Confirming records who confirmed and the checks that triggered. Review decisions are not changed; assignments that disappear leave current views.</p>
   </div>
  </Dialog>}

  <section className="settings-card space-y-3" aria-label="Source configuration">
   <h2 className="settings-subheading">
    <FileSpreadsheet size={18} aria-hidden="true" />
    Source configuration
    <InfoTip label="Source import behavior">Choose where the file comes from, validate it and import it. Invalid or empty files never replace active data. Completed imports take effect immediately and are not undone by Cancel in Settings.</InfoTip>
   </h2>
   <p className="ui-description">Reference extract: <strong>{extractMeta[source].file}</strong> — {extractMeta[source].summary} Any matching <code>.csv</code> filename and authorized path are accepted.</p>
   {source==='roles'&&evidence.source?.loaded&&tcodeEvidence.source&&!tcodeEvidence.source.loaded&&(
    <p role="status" className="text-sm text-[var(--warning)]">Role Transactions (sap_role_tcode.csv) is not loaded yet — Role Catalogue entries will show 0 transactions until it is imported.</p>
   )}
   {server&&<fieldset className="source-location" disabled={busy}><legend>File location</legend>
    <label data-checked={sourceKind==='upload'||undefined}><input type="radio" name={`${source}-location`} checked={sourceKind==='upload'} onChange={()=>setSourceKind('upload')}/><span><strong>Upload from this device</strong><small>A copy of a file from the device running your browser.</small></span></label>
    <label data-checked={sourceKind==='host'||undefined}><input type="radio" name={`${source}-location`} checked={sourceKind==='host'} onChange={()=>setSourceKind('host')}/><span><strong>File on the AuthLens host</strong><small>A local or network file the AuthLens server reads directly{runtime.data?' and can refresh':''}.</small></span></label>
   </fieldset>}
   {browser&&(!server||sourceKind==='upload')&&<BrowserSourceUpload source={source} disabled={busy} fileInput={uploadInput} onUpload={file=>activate(file.name,'static',file)}/>}
   {server&&sourceKind==='host'&&<ServerFileSource source={source} revision={draft.revision} profile={profile} disabled={busy} onActivate={(chosen,hash)=>activate(chosen,mode,undefined,false,hash)}/>}
   {browser&&<p className="ui-description">Configured file: <strong>{savedPath.split(/[\\/]/).pop()?.replace(/^[a-f0-9]{32}-/,'')||(evidence.source?.configured?'Configured (location redacted)':'Not configured')}</strong></p>}
   {!server&&<section className="space-y-2" aria-label="File on this computer">{browser&&<p className="ui-description">Or select a local or network path on this computer so Dynamic mode can refresh it.</p>}
   <SourceFileField label={source==='roles'?'Role Catalogue CSV location':source==='role_suffixes'?'Role Suffixes CSV location':source==='role_tcodes'?'Role Transactions CSV location':source==='users'?'User CSV file location':source==='sod'?'SoD Matrix CSV location':'Employee Directory CSV location'} value={path} onChange={value=>{setPath(value);onCandidate(value)}} inputRef={inputRef} disabled={busy} browseDisabled={pending} browseLabel="Browse CSV" placeholder="Absolute local or server-visible CSV path" onCommit={force=>{if(force||path.trim()!==lastAttempt.current)void activate(path)}} onBrowse={browse} hideBrowse/>
   </section>}
   {hint&&<p role="status" className="ui-description">{hint}</p>}
  </section>

  <section className="settings-card space-y-2" aria-label="Update behavior">
   <h3 className="settings-subheading">
    <RefreshCw size={17} aria-hidden="true" />
    Update behavior
   </h3>
   <SourceMode value={mode} disabled={busy} onChange={onMode} location={!server?'desktop':sourceKind==='host'?'host':'upload'} saved={savedMode}/>
  </section>

  <section className="settings-card space-y-3" aria-label="Source status">
   <h3 className="settings-subheading">
    <Activity size={17} aria-hidden="true" />
    Source status
   </h3>
   {evidence.source?<SourceHealthSummary source={evidence.source}/>:<p role="status" className="text-sm text-[var(--muted)]">Checking current source status…</p>}
   {(pending||loading)&&<p role="status" className="ui-toolbar"><Loader2 size={16} className="animate-spin" aria-hidden="true"/>{importPhase||'Reading and validating sources…'}</p>}
   {feedback&&<p role="status" className="text-sm">{feedback}</p>}
   {error&&<p role="alert" className="text-sm text-[var(--error)]">Failed — {error} No source data was replaced.{savedPath?` The active file is unchanged: ${savedPath.split(/[\\/]/).pop()}.`:''}</p>}
   {source!=='roles'&&evidence.source?.enabled===false&&evidence.source.loaded&&<div className="flex flex-wrap items-center gap-2 text-sm text-[var(--muted)]"><span>Imported data is retained while this feature is disabled.</span><Button size="compact" variant="ghost" onClick={onFeatures}><Settings2 size={14} aria-hidden="true"/>Open Feature Settings</Button></div>}
  </section>

  <section className="settings-card space-y-3" aria-label="Source actions">
   <h3 className="settings-subheading">
    <Wrench size={17} aria-hidden="true" />
    Source actions
   </h3>
   <div className="source-actions-bar">
    <div className="ui-actions">
     <Button disabled={busy||(!path.trim()&&!evidence.source?.configured)} onClick={()=>void activate(path)} title="Explicitly revalidate the selected file, including Static sources; only a valid non-empty replacement is activated."><RefreshCw size={16} aria-hidden="true"/>Refresh source</Button>
     <Button disabled={!evidence.source?.loaded} onClick={()=>setPreview(true)}><Eye size={16} aria-hidden="true"/>Preview data</Button>
     <Button disabled={!latest?.id} onClick={()=>setChanges(true)} title="View the latest retained source change report."><FileDiff size={16} aria-hidden="true"/>View changes</Button>
     <Button disabled={!evidence.source} onClick={()=>setTechnical(true)}><Info size={16} aria-hidden="true"/>Technical source details</Button>
    </div>
    <Button variant="destructive" disabled={busy||!savedPath} onClick={()=>{if(window.confirm('Clear this source and its loaded data? The original CSV is not deleted.')){setError('');setPending(true);void onClear().then(()=>{if(mounted.current){setPath('');setFeedback('Source data cleared.')}}).catch(cause=>{if(mounted.current)setError(cause instanceof Error?cause.message:'Source could not be cleared.')}).finally(()=>{if(mounted.current)setPending(false)})}}}><Trash2 size={16} aria-hidden="true"/>Clear source data</Button>
   </div>
  </section>

  {technical&&evidence.source&&<SourceDetailsDialog source={evidence.source} onClose={()=>setTechnical(false)}/>}
  {changes&&latest&&<RefreshReportDialog report={latest} mode="changes" onClose={()=>setChanges(false)}/>}
  {preview&&source==='sod'&&<SodSourceInspection onClose={()=>setPreview(false)}><section aria-label="Imported SoD records" className="space-y-2"><h3 className="text-base font-semibold">Imported records</h3><SnapshotRows source={source}/></section></SodSourceInspection>}
  {preview&&source!=='sod'&&<Dialog title={`${names[source]} snapshot preview`} onClose={()=>setPreview(false)}><p className="ui-description">Current validated snapshot; the original CSV is not reread.</p>{source==='employees'?<section aria-label="Directory import preview"><DirectoryPreview snapshot path={savedPath||'snapshot'} digest={draft.employee_snapshot_id||''} revision={draft.revision}/></section>:<SnapshotRows source={source}/>}</Dialog>}
 </section>
}
function SnapshotRows({source}:{source:CSVSource}) {
 const [offset,setOffset]=useState(0)
 const result=useQuery({queryKey:['source-preview',source,offset],queryFn:()=>apiRequest<{columns:string[];items:Record<string,string>[];total:number;limit:number}>(`/api/data-sources/${source}/preview?offset=${offset}`)})
 if(result.isError)return <p role="alert">Snapshot preview could not be loaded.</p>
 if(!result.data)return <p role="status">Loading snapshot preview…</p>
 const {columns,items,total,limit}=result.data
 return <><p>{total.toLocaleString()} source records</p><DataTable caption="Imported source records"><thead><tr>{columns.map(column=><th key={column}>{column}</th>)}</tr></thead><tbody>{items.map((row,index)=><tr key={index}>{columns.map(column=><td key={column}>{row[column]}</td>)}</tr>)}</tbody></DataTable><Pagination label="Source preview pages" offset={offset} total={total} limit={limit} onChange={setOffset}/></>
}
