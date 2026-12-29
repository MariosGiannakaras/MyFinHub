export const requiredAccessibilityAudits=['aria-allowed-attr','aria-prohibited-attr','aria-required-children','aria-required-parent','color-contrast','label-content-name-mismatch'];

export function accessibilityAuditFailures(audits){
  return requiredAccessibilityAudits.filter(id=>{
    const result=audits?.[id];
    return !(result?.score===1||(result?.score===null&&result.scoreDisplayMode==='notApplicable'));
  });
}
