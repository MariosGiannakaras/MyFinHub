import type { FinanceData } from '../types';
import { money, shortDate } from '../lib/format';
import { selectFinancialPosition } from '../lib/selectors';
import { Surface } from './Surface';
import './FinancialPositionSummary.css';

export function FinancialPositionSummary({data,asOf,privacyVisible}:{data:FinanceData;asOf:string;privacyVisible:boolean}){
  const position=selectFinancialPosition(data,asOf);
  const amount=(value:number)=>privacyVisible?money.format(value):'•••••• €';
  return <Surface as="section" variant="flat" className="panel" aria-label="Περιουσία και ρευστότητα" data-financial-position data-complete={position.complete?'true':'false'}>
    <div className="panel-head"><div><span>Περιουσία και ρευστότητα</span><small>Στις {shortDate(asOf)} · υπόλοιπα και τεκμηριωμένες οφειλές</small></div></div>
    <dl className="financial-position-grid">
      <div><dt>Διαθέσιμα χρήματα</dt><dd data-position-value="available">{amount(position.available)}</dd><dd><small>Χωρίς πιστωτικά όρια και εξαιρούμενους λογαριασμούς</small></dd></div>
      <div><dt>Περιουσιακά στοιχεία</dt><dd data-position-value="assets">{amount(position.assets)}</dd><dd><small>Περιλαμβάνονται απαιτήσεις {amount(position.receivables)}</small></dd></div>
      <div><dt>{position.complete?'Υποχρεώσεις':'Γνωστές υποχρεώσεις'}</dt><dd data-position-value="liabilities">{amount(position.knownLiabilities)}</dd><dd><small>Πιστωτικές {amount(position.creditDebt)} · κεφάλαιο δανείων {amount(position.externalPrincipal)}{position.negativeBalances>0?' · αρνητικά υπόλοιπα':''}</small></dd></div>
      <div><dt>{position.complete?'Καθαρή περιουσία':'Καθαρή περιουσία · γνωστό μέρος'}</dt><dd data-position-value="net-worth">{amount(position.knownSubtotal)}</dd><dd><small>{position.complete?'Περιουσία μείον υποχρεώσεις':'Δεν αποτελεί πλήρη αποτίμηση.'}</small></dd></div>
    </dl>
    {!position.complete?<p className="logic-note compact">Η καθαρή περιουσία δεν είναι πλήρως υπολογίσιμη.{position.unknownLoans.length?' Υπάρχουν υποχρεώσεις χωρίς τεκμηριωμένο υπόλοιπο κεφαλαίου.':''}{position.uncertainCredit?' Χρειάζεται επιβεβαίωση θετικού υπολοίπου πιστωτικής.':''} Δεν υπολογίζονται μελλοντικοί τόκοι ή εσωτερικά δάνεια ως χρέος.</p>:null}
  </Surface>;
}
