import { X } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Button } from './Button';
import { DialogShell } from './DialogShell';
import { IconButton } from './IconButton';
import { FormError } from './FormError';
import '../styles/confirm-dialog.css';

export type ConfirmDialogTone='default'|'destructive';

export function ConfirmDialog({
  open,title,description,details,error='',confirmLabel='Επιβεβαίωση',cancelLabel='Ακύρωση',tone='default',busy=false,confirmDisabled=false,motionMode='system',onConfirm,onCancel,
}:{
  open:boolean;title:string;description:string;details?:ReactNode;error?:string;confirmLabel?:string;cancelLabel?:string;tone?:ConfirmDialogTone;busy?:boolean;confirmDisabled?:boolean;motionMode?:'system'|'reduced'|'full';onConfirm:()=>void;onCancel:()=>void;
}){
  const titleId=useId();
  const descriptionId=useId();
  const errorId=useId();
  const cancel=()=>{if(!busy)onCancel()};
  const confirm=()=>{if(!busy&&!confirmDisabled)onConfirm()};
  return <DialogShell
    open={open}
    className="app-confirm-dialog"
    role="alertdialog"
    ariaLabelledBy={titleId}
    ariaDescribedBy={error?`${descriptionId} ${errorId}`:descriptionId}
    busy={busy}
    motionMode={motionMode}
    preferredFocus='[data-autofocus="true"]'
    onRequestClose={cancel}
    dataAttributes={{'data-tone':tone,'data-has-details':details?true:undefined}}
  >
    <header><div><small>{tone==='destructive'?'ΕΠΙΒΕΒΑΙΩΣΗ ΕΝΕΡΓΕΙΑΣ':'ΕΠΙΒΕΒΑΙΩΣΗ'}</small><h2 id={titleId}>{title}</h2><p id={descriptionId}>{description}</p>{error?<FormError id={errorId}>{error}</FormError>:null}</div><IconButton aria-label="Κλείσιμο επιβεβαίωσης" disabled={busy} onClick={cancel}><X aria-hidden="true"/></IconButton></header>
    {details?<div className="app-confirm-details" role="region" aria-label="Λεπτομέρειες επιβεβαίωσης" tabIndex={0}>{details}</div>:null}
    <footer>
      <Button variant="secondary" data-autofocus="true" disabled={busy} onClick={cancel}>{cancelLabel}</Button>
      <Button variant={tone==='destructive'?'danger':'primary'} data-action-tone={tone} disabled={busy||confirmDisabled} onClick={confirm}>{confirmLabel}</Button>
    </footer>
  </DialogShell>;
}
