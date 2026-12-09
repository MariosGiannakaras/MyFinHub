import {Eye,EyeOff} from 'lucide-react';
import {Button} from './Button';

/** One shared control contract, bound to the owning session visibility state. */
export function MoneyVisibilityToggle({visible,onChange}:{visible:boolean;onChange:(visible:boolean)=>void}){
  return <Button type="button" variant="secondary" className="privacy-toggle" aria-pressed={visible} onClick={()=>onChange(!visible)}>{visible?<EyeOff size={16}/>:<Eye size={16}/>} {visible?'Απόκρυψη ποσών':'Εμφάνιση ποσών'}</Button>;
}
