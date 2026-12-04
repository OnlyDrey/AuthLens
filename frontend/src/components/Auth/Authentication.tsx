import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode,type FormEvent} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {ApiError,apiRead,apiRequest,setSessionRole} from '@/api/client'
import {SessionTimeout,SESSION_CHANNEL} from './SessionTimeout'
import {Button} from '@/components/Shared/Button'
import {FormField,Input,PasswordInput} from '@/components/Shared/Controls'
import {ConfirmDialog} from '@/components/Shared/ConfirmDialog'
import {Select} from '@/components/Shared/Select'
import {Check,Circle,LogOut,LogIn,KeyRound,ShieldCheck} from 'lucide-react'
import {Dialog} from '@/components/Shared/Dialog'
import {DataTable,LoadingState,MetadataList,StatusBadge} from '@/components/Shared/Presentation'
import {formatTimestamp} from '@/lib/dateFormat'

export type AccessScope = 'all' | 'selected' | 'none'
export interface Account {id:string;username:string;display_name:string;role:'administrator'|'reviewer'|'viewer';enabled:boolean;revision:number;last_login:number|null;access_scope?:AccessScope;access_groups?:string[];permissions?:string[];theme?:'light'|'dark'|'system'|null;default_theme?:'light'|'dark'|'system'}
interface Auth {user:Account|null;session:boolean;canAdmin:boolean;canReview:boolean;can:(permission:string)=>boolean;reload:()=>Promise<void>;logout:()=>Promise<void>}
const Context=createContext<Auth>({user:null,session:false,canAdmin:false,canReview:false,can:()=>false,reload:async()=>{},logout:async()=>{}})
export const useAuthentication=()=>useContext(Context)
export function Permission({permission,children}:{permission:string;children:ReactNode}){
 return useAuthentication().can(permission)?<>{children}</>:null
}
const messages:Record<string,string>={invalid_credentials:'Username or password was not accepted.',temporarily_throttled:'Too many attempts. Wait briefly before trying again.',invalid_activation:'The code is invalid, expired or exhausted. Request another code from the local administrator.',last_administrator:'Keep at least one enabled Administrator.',stale_user:'This account changed. Reload before saving.',password_length:'Use a passphrase of 12–1024 characters.',invalid_access_scope:'Choose All SAP User Groups, Selected SAP User Groups, or No SAP user access.',access_groups_required:'Select at least one SAP User Group when using Selected SAP User Groups.',user_scope_forbidden:'You do not have access to this SAP user under your configured SAP User Group scope.'}
const deletionMessages:Record<string,string>={cannot_delete_self:'You cannot delete your own account.',username_mismatch:'The account no longer matches your confirmation. Reload before deleting.',confirmation_required:'Confirm this action before continuing.'}
export const authMessage=(error:unknown)=>error instanceof Error?(messages[error.message.split(' Reference:')[0]]||deletionMessages[error.message.split(' Reference:')[0]]||error.message):'The operation could not be completed.'

export function describeAccessScope(account:Pick<Account,'role'|'access_scope'|'access_groups'>):{label:string;detail?:string;tone:'accent'|'info'|'warning'|'neutral'}{
 if(account.role==='administrator'||account.access_scope==='all')return {label:'All SAP User Groups',tone:account.role==='administrator'?'accent':'neutral'}
 if(account.access_scope==='selected'){
  const groups=account.access_groups||[]
  if(groups.length===0)return {label:'No SAP user access',detail:'No groups assigned',tone:'warning'}
  const preview=groups.slice(0,3).join(', ')
  return {label:`Selected (${groups.length})`,detail:groups.length>3?`${preview} +${groups.length-3} more`:preview,tone:'info'}
 }
 return {label:'No SAP user access',tone:'warning'}
}

function scopeFingerprint(account:Account|null){
 if(!account)return ''
 return `${account.id}|${account.role}|${account.access_scope??'none'}|${(account.access_groups||[]).join('\u001f')}`
}

export function AuthenticationGate({children}:{children:ReactNode}) {
 const qc=useQueryClient(),[notice,setNotice]=useState(''),[ready,setReady]=useState(false),[session,setSession]=useState(false),[setup,setSetup]=useState(false),[user,setUser]=useState<Account|null>(null),[error,setError]=useState('')
 const requestSequence=useRef(0)
 const lastScopeRef=useRef('')
 const reload=useCallback(async(passive=false)=>{
  const sequence=++requestSequence.current,next=passive?await apiRead<Account>('/api/auth/me','passive'):await apiRequest<Account>('/api/auth/me')
  if(sequence===requestSequence.current){
   const nextFingerprint=scopeFingerprint(next)
   if(lastScopeRef.current&&lastScopeRef.current!==nextFingerprint){
    void qc.cancelQueries()
    qc.clear()
   }
   lastScopeRef.current=nextFingerprint
   setSessionRole(next.role)
   setUser(next)
  }
 },[qc])
 useEffect(()=>{
  if(!session||!user)return
  // Background refreshes (theme and role changes made elsewhere) are passive: they never keep an abandoned session alive (BUG-04).
  const refresh=()=>{void reload(true).catch(()=>undefined)}
  const timer=window.setInterval(refresh,30000)
  window.addEventListener('focus',refresh)
  return()=>{window.clearInterval(timer);window.removeEventListener('focus',refresh)}
 },[session,user,reload])
 useEffect(()=>{
  let mounted=true
  void apiRequest<{provider:string;setup_required:boolean}>('/api/auth/state').then(async state=>{
   if(!mounted)return
   if(state.provider==='local-sessions'){
    setSession(true);setSetup(state.setup_required)
    if(!state.setup_required){try{await reload()}catch(error){if(!(error instanceof ApiError&&error.status===401))throw error}}
   }
   if(mounted)setReady(true)
  }).catch(error=>{
   if(!mounted)return
   // Desktop only: the launch capability of an earlier run was refused. That is not a sign-in question; the application shell
   // must mount so its guarded session recovery reloads the trusted document (no sign-in form, no error card that blocks it).
   if(error instanceof ApiError&&error.kind==='session'){setReady(true);return}
   setError(authMessage(error))
  })
  const expired=(event:Event)=>{
   const reason=(event as CustomEvent<{reason?:string}>).detail?.reason
   setNotice(reason==='inactivity'?'You were signed out after a period of inactivity. Sign in again to continue; unsaved changes were not submitted.':reason==='absolute'?'Your session reached its maximum length. Sign in again to continue.':reason==='signed-out'?'You signed out in another window.':'Your session ended. Sign in again to continue.')
   requestSequence.current++;lastScopeRef.current='';void qc.cancelQueries();qc.clear();setUser(null);setSessionRole(null)}
  window.addEventListener('authlens-sign-in-required',expired)
  return()=>{mounted=false;window.removeEventListener('authlens-sign-in-required',expired)}
 },[qc,reload])
 const logout=async()=>{try{await apiRequest('/api/auth/logout','POST')}catch(error){if(!(error instanceof ApiError&&error.status===401))throw error}
  try{const channel=new BroadcastChannel(SESSION_CHANNEL);channel.postMessage({type:'signed-out'});channel.close()}catch{/* other windows notice on their next request */}
  requestSequence.current++;lastScopeRef.current='';void qc.cancelQueries();qc.clear();setUser(null);setSessionRole(null);setNotice('')}
 if(!ready)return <div className="startup-screen"><div className="startup-card">{error?<><p role="alert">{error}</p><Button onClick={()=>location.reload()}>Retry connection</Button></>:<LoadingState/>}</div></div>
 if(session&&!user)return <Login setup={setup} notice={notice} onActivated={()=>setSetup(false)} onReady={async()=>{setSetup(false);setNotice('');qc.clear();await reload()}}/>
 const can=(permission:string)=>!session||!!user?.permissions?.includes(permission)
 return <Context.Provider value={{user,session,canAdmin:can('admin'),canReview:can('review'),can,reload:()=>reload(),logout}}>{children}{session&&user&&<SessionTimeout onSignOut={logout}/>}</Context.Provider>
}
function Login({setup,notice='',onActivated,onReady}:{setup:boolean;notice?:string;onActivated:()=>void;onReady:()=>Promise<void>}){
 const [mode,setMode]=useState<'login'|'reset'|'recover'>(setup?'recover':'login'),[username,setUsername]=useState(''),[display,setDisplay]=useState(''),[password,setPassword]=useState(''),[code,setCode]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('')
 const submit=async(event:FormEvent)=>{
  event.preventDefault();if(busy)return;setBusy(true);setError('');setMessage('')
  try{
   if(setup){await apiRequest('/api/auth/activate','POST',{username,display_name:display,password,code});onActivated();setMode('login');await apiRequest('/api/auth/login','POST',{username,password});await onReady()}
   else if(mode==='login'){await apiRequest('/api/auth/login','POST',{username,password});await onReady()}
   else{await apiRequest('/api/auth/'+(mode==='reset'?'reset':'recover'),'POST',{code,password});setPassword('');setCode('');setMode('login');setMessage('Password updated. Sign in with your new password.')}
  }catch(error){setError(authMessage(error))}finally{setBusy(false)}
 }
 return <main id="main-content" className="startup-screen"><section className="startup-card"><img src="/logo.png" alt="AuthLens" className="w-20 h-20 object-contain mx-auto"/><h1 className="text-2xl font-semibold">{setup?'Set up AuthLens':mode==='login'?'Sign in to AuthLens':'Reset password'}</h1>
 <form onSubmit={event=>void submit(event)} className="grid gap-4 text-left mt-4">
 {(setup||mode==='login')&&<FormField label="Username"><Input autoComplete="username" value={username} maxLength={100} required onChange={e=>setUsername(e.target.value)}/></FormField>}
 {setup&&<FormField label="Display name"><Input autoComplete="name" value={display} maxLength={120} required onChange={e=>setDisplay(e.target.value)}/></FormField>}
 {(setup||mode!=='login')&&<FormField label="One-time code" description={setup?'Generate a code in the local Service Manager or server administration command. Codes expire after 15 minutes.':'Use the code supplied by your administrator.'}><Input autoComplete="off" value={code} required onChange={e=>setCode(e.target.value)}/></FormField>}
 <FormField label={setup||mode!=='login'?'New password':'Password'}><PasswordInput autoComplete={setup||mode!=='login'?'new-password':'current-password'} minLength={setup||mode!=='login'?12:undefined} maxLength={1024} value={password} required onChange={e=>setPassword(e.target.value)}/></FormField>
 {notice&&!error&&!message&&<p role="status" className="text-sm text-secondary">{notice}</p>}{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 <Button type="submit" variant="primary" loading={busy}>{!busy&&(setup?<ShieldCheck size={18} aria-hidden="true"/>:mode==='login'?<LogIn size={18} aria-hidden="true"/>:<KeyRound size={18} aria-hidden="true"/>)}{setup?'Create administrator':mode==='login'?'Sign in':'Set password'}</Button>
 {!setup&&<div className="flex flex-wrap justify-center gap-2"><Button disabled={busy} variant="ghost" onClick={()=>{setMode(mode==='login'?'reset':'login');setError('');setPassword('')}}>{mode==='login'?<KeyRound size={16} aria-hidden="true"/>:<LogIn size={16} aria-hidden="true"/>}{mode==='login'?'Use password reset code':'Back to sign in'}</Button>{mode==='reset'&&<Button variant="ghost" disabled={busy} onClick={()=>setMode('recover')}>Local administrator recovery</Button>}</div>}
 </form></section></main>
}
interface AccountSession {id:string;created:number;seen:number;current:boolean}
const roleLabels:Record<Account['role'],string>={administrator:'Administrator',reviewer:'Reviewer',viewer:'Viewer'}
const roleTones:Record<Account['role'],'accent'|'info'|'neutral'>={administrator:'accent',reviewer:'info',viewer:'neutral'}
export const RoleBadge=({role}:{role:Account['role']})=><StatusBadge tone={roleTones[role]??'neutral'}>{roleLabels[role]??role}</StatusBadge>
/** Server timestamps (Unix seconds) in AuthLens's established locale-aware 24-hour date/time format across profile, sessions and administration. */
export const formatAccountTime=(seconds:number|null|undefined)=>seconds?formatTimestamp(new Date(seconds*1000).toISOString(),'Never'):'Never'
/** The server's password policy (auth_store / AccountStore): 12 to 1024 characters. Shown as guidance; the server remains the authority. */
export const PASSWORD_MIN=12, PASSWORD_MAX=1024
type Feedback={kind:'status'|'alert';text:string}|null
const FeedbackText=({value}:{value:Feedback})=>value?<p role={value.kind} className="account-feedback">{value.text}</p>:null

export function MyProfile({onClose}:{onClose:()=>void}){
 const auth=useAuthentication(),user=auth.user
 const [name,setName]=useState(user?.display_name||''),[current,setCurrent]=useState(''),[password,setPassword]=useState(''),[confirmation,setConfirmation]=useState('')
 const [sessions,setSessions]=useState<AccountSession[]|null>(null),[busy,setBusy]=useState<''|'profile'|'password'|'sessions'|'logout'|'theme'>(''),[confirmOthers,setConfirmOthers]=useState(false)
 const [profileFeedback,setProfileFeedback]=useState<Feedback>(null),[passwordFeedback,setPasswordFeedback]=useState<Feedback>(null),[sessionFeedback,setSessionFeedback]=useState<Feedback>(null)
 const load=useCallback(async()=>{const data=await apiRequest<{items:AccountSession[]}>('/api/auth/sessions');setSessions([...data.items].sort((a,b)=>Number(b.current)-Number(a.current)||b.seen-a.seen))},[])
 useEffect(()=>{void load().catch(e=>setSessionFeedback({kind:'alert',text:authMessage(e)}))},[load])
 const run=async(kind:Exclude<typeof busy,''>,feedback:(value:Feedback)=>void,action:()=>Promise<string|void>)=>{
  if(busy)return;setBusy(kind);feedback(null)
  try{const text=await action();if(text)feedback({kind:'status',text})}catch(error){feedback({kind:'alert',text:authMessage(error)})}finally{setBusy('')}
 }
 const trimmed=name.trim(),nameChanged=!!user&&trimmed!==user.display_name
 const lengthOk=password.length>=PASSWORD_MIN&&password.length<=PASSWORD_MAX,matches=password.length>0&&password===confirmation
 const passwordReady=!!current&&lengthOk&&matches
 const others=(sessions||[]).filter(session=>!session.current).length
 return <Dialog size="medium" title="My Profile" description="Your AuthLens account, password and signed-in sessions." onClose={()=>{if(!busy)onClose()}}
  footer={<><Button variant="ghost" loading={busy==='logout'} disabled={!!busy&&busy!=='logout'} onClick={()=>void run('logout',setSessionFeedback,auth.logout)}><LogOut size={16} aria-hidden="true"/>Sign out</Button><Button disabled={!!busy} onClick={onClose}>Close</Button></>}>
 <section className="account-section" aria-labelledby="profile-information">
  <header><h3 id="profile-information">Profile information</h3><p className="ui-description">Your display name appears in review history and audit records.</p></header>
  <MetadataList items={[{label:'Username',value:<span className="font-mono">{user?.username}</span>},{label:'Role',value:user?<RoleBadge role={user.role}/>:'—'},{label:'SAP user scope',value:user?(()=>{const s=describeAccessScope(user);return <span className="inline-flex flex-wrap items-center gap-1.5"><StatusBadge tone={s.tone}>{s.label}</StatusBadge>{s.detail&&<span className="text-xs text-[var(--muted)]">{s.detail}</span>}</span>})():'—'},{label:'Last sign-in',value:formatAccountTime(user?.last_login)}]}/>
  <form className="grid gap-3" onSubmit={event=>{event.preventDefault();if(!nameChanged||!trimmed)return;void run('profile',setProfileFeedback,async()=>{await apiRequest('/api/auth/profile','POST',{display_name:trimmed,expected_revision:user?.revision});await auth.reload();setName(trimmed);return 'Profile saved.'})}}>
   <FormField label="Display name" description={!trimmed?'Enter a display name.':undefined}><Input value={name} maxLength={120} autoComplete="name" required aria-invalid={!trimmed||undefined} onChange={e=>{setName(e.target.value);setProfileFeedback(null)}}/></FormField>
   <div className="account-actions"><FeedbackText value={profileFeedback}/><Button type="submit" variant="primary" size="compact" loading={busy==='profile'} disabled={(!!busy&&busy!=='profile')||!nameChanged||!trimmed}>Save changes</Button></div>
  </form>
 </section>
 <section className="account-section" aria-label="Personal appearance">
  <FormField label="Personal theme"><Select value={user?.theme||'default'} disabled={!!busy} onChange={event=>{const theme=event.target.value;void run('theme',setProfileFeedback,async()=>{await apiRequest('/api/auth/preferences/theme','POST',{theme});await auth.reload();return 'Personal theme saved.'})}}><option value="default">Application default</option><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></Select></FormField>
  <p className="ui-description">Applies only to your account across browsers and devices. Other sessions update within 30 seconds or when focused.</p>
 </section>
 <section className="account-section" aria-labelledby="password-security">
  <header><h3 id="password-security">Password and security</h3><p className="ui-description">Changing your password signs you out of every session, including this one.</p></header>
  <form className="account-form-grid" onSubmit={event=>{event.preventDefault();if(!passwordReady)return;void run('password',setPasswordFeedback,async()=>{await apiRequest('/api/auth/password','POST',{current_password:current,new_password:password});setCurrent('');setPassword('');setConfirmation('');await auth.logout()})}}>
   <div className="account-form-wide"><FormField label="Current password"><PasswordInput autoComplete="current-password" value={current} maxLength={PASSWORD_MAX} onChange={e=>{setCurrent(e.target.value);setPasswordFeedback(null)}}/></FormField></div>
   <FormField label="New password"><PasswordInput autoComplete="new-password" value={password} maxLength={PASSWORD_MAX} aria-invalid={(password.length>0&&!lengthOk)||undefined} onChange={e=>{setPassword(e.target.value);setPasswordFeedback(null)}}/></FormField>
   <FormField label="Confirm new password"><PasswordInput autoComplete="new-password" value={confirmation} maxLength={PASSWORD_MAX} aria-invalid={(confirmation.length>0&&!matches)||undefined} onChange={e=>{setConfirmation(e.target.value);setPasswordFeedback(null)}}/></FormField>
   <ul className="password-rules account-form-wide" aria-label="Password requirements">
    <li data-met={lengthOk}>{lengthOk?<Check size={14} aria-hidden="true"/>:<Circle size={14} aria-hidden="true"/>}{PASSWORD_MIN} to {PASSWORD_MAX} characters{password.length>0&&!lengthOk?` (now ${password.length})`:''}</li>
    <li data-met={matches}>{matches?<Check size={14} aria-hidden="true"/>:<Circle size={14} aria-hidden="true"/>}Both new password fields match</li>
   </ul>
   <div className="account-actions account-form-wide"><FeedbackText value={passwordFeedback}/><Button type="submit" variant="primary" size="compact" loading={busy==='password'} disabled={(!!busy&&busy!=='password')||!passwordReady}>Change password and sign out</Button></div>
  </form>
 </section>
 <section className="account-section" aria-labelledby="active-sessions">
  <header><h3 id="active-sessions">Active sessions</h3><p className="ui-description">Browsers signed in to this account. Sessions end after inactivity or when signed out.</p></header>
  {sessions===null?(sessionFeedback?null:<LoadingState/>):<DataTable caption="Active sessions" density="compact" tableClassName="w-full"><thead><tr><th scope="col">Session</th><th scope="col">Signed in</th><th scope="col">Last activity</th></tr></thead><tbody>{sessions.map(session=><tr key={session.id}><td>{session.current?<StatusBadge tone="success">This session</StatusBadge>:'Other session'}</td><td>{formatAccountTime(session.created)}</td><td>{formatAccountTime(session.seen)}</td></tr>)}</tbody></DataTable>}
  <div className="account-actions"><FeedbackText value={sessionFeedback}/><Button size="compact" disabled={!!busy||!others} loading={busy==='sessions'} title={!others?'No other sessions are signed in.':undefined} onClick={()=>setConfirmOthers(true)}>Sign out other sessions</Button></div>
 </section>
 {confirmOthers&&<ConfirmDialog title="Sign out other sessions?" confirmLabel="Sign out other sessions" onCancel={()=>setConfirmOthers(false)} onConfirm={()=>{setConfirmOthers(false);void run('sessions',setSessionFeedback,async()=>{await apiRequest('/api/auth/logout-others','POST');await load();return 'Other sessions signed out.'})}}><p>{others===1?'1 other session':`${others} other sessions`} will be signed out immediately. This session stays signed in.</p></ConfirmDialog>}
 </Dialog>
}
