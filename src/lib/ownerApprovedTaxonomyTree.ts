import type { CategoryDefinition } from '../types.js';

/** 2026-10-23 owner-approved labels and order, sourced from the owner's Excel, not QA ledger rows. */
export const OWNER_EXPENSE_TREE:CategoryDefinition[]=[
  {name:'JobFood',subcategories:[]},
  {name:'Καφές',subcategories:[]},
  {name:'Τσιγάρα',subcategories:[]},
  {name:'Ψιλικά',subcategories:[]},
  {name:'Φαγητό',subcategories:[]},
  {name:'Ψηφιακή υπηρεσία',subcategories:['AI & Λογισμικό','Streaming','Cloud & Αποθήκευση','VPN & Ασφάλεια','Gaming','Εκπαιδευτική εφαρμογή','Λοιπή ψηφιακή συνδρομή']},
  {name:'Όχημα',subcategories:['Βενζίνη','Service','ΚΤΕΟ','Ασφάλεια','Parking']},
  {name:'Σούπερ μάρκετ',subcategories:[]},
  {name:'Μετακίνηση',subcategories:['AthenaCard','ΚΤΕΛ','Ταξί','Ακτοπλοϊκό εισιτήριο','Αεροπορικό εισιτήριο','Τρένο','Διόδια']},
  {name:'Τηλεπικοινωνίες',subcategories:['Κινητή τηλεφωνία','Σταθερή & Internet','Δορυφορικό Internet']},
  {name:'Ψυχαγωγία',subcategories:['Κινηματογράφος','Θέατρο','Ποτό & Νυχτερινή έξοδος','Εκδήλωση']},
  {name:'Αγορά',subcategories:['Ρούχο','Παπούτσι','Ηλεκτρονική συσκευή','Λοιπή αγορά']},
  {name:'Κούρεμα',subcategories:[]},
  {name:'Λογαριασμός κατοικίας',subcategories:['Ρεύμα','Νερό','Κοινόχρηστα','Λοιπός λογαριασμός κατοικίας']},
  {name:'Δώρο & Δωρεά',subcategories:['Δώρο οικογένειας','Δώρο φίλου','Δωρεά','Οικογενειακή οικονομική ενίσχυση']},
  {name:'Χρηματοοικονομικά έξοδα',subcategories:['Τραπεζική προμήθεια','Τραπεζικό πακέτο','Χρεωστικός τόκος & Επιβάρυνση']},
  {name:'Υγεία',subcategories:['Φαρμακείο','Γιατρός','Εξέταση']},
  {name:'Ταξίδι',subcategories:['Διαμονή','Τουριστική δραστηριότητα','Λοιπό ταξιδιωτικό έξοδο']},
  {name:'Σπίτι',subcategories:['Οικιακή συσκευή','Έπιπλο & Είδος σπιτιού','Συντήρηση & Επισκευή']},
  {name:'Άλλο',subcategories:['Μη ταξινομημένο','Λοιπό έκτακτο έξοδο']},
];

export const OWNER_INCOME_TREE:CategoryDefinition[]=[
  {name:'Μισθοδοσία & Εργασία',subcategories:['Βασικός μισθός','Υπερωρία','Δώρο Χριστουγέννων','Δώρο Πάσχα','Επίδομα αδείας','Έκτακτη εργασία']},
  {name:'Δώρο & Οικογενειακή ενίσχυση',subcategories:['Οικογένεια','Φίλος','Άλλη μη επιστρεπτέα παροχή']},
  {name:'Κρατική / Ασφαλιστική παροχή',subcategories:['ΔΥΠΑ','Ασφαλιστική παροχή','Επιστροφή φόρου','Επίδομα']},
  {name:'Τόκος & Απόδοση',subcategories:['Πιστωτικός τόκος','Επενδυτική απόδοση']},
  {name:'Πώληση',subcategories:['Προσωπικό αντικείμενο','Ηλεκτρονική συσκευή','Λοιπή πώληση']},
  {name:'Άλλο πραγματικό έσοδο',subcategories:['Λοιπό μη ταξινομημένο έσοδο']},
];
