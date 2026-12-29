import {test} from 'node:test';
import assert from 'node:assert/strict';
import {accessibilityAuditFailures,requiredAccessibilityAudits} from './lighthouse-accessibility-contract.mjs';
const passing=()=>Object.fromEntries(requiredAccessibilityAudits.map(id=>[id,{score:1,scoreDisplayMode:'binary'}]));
test('accepts passed and explicitly inapplicable audits',()=>{const audits=passing();audits['aria-required-parent']={score:null,scoreDisplayMode:'notApplicable'};assert.deepEqual(accessibilityAuditFailures(audits),[]);});
test('fails on concrete violations, error and missing audits irrespective of aggregate score',()=>{const audits=passing();audits['color-contrast']={score:0};audits['aria-allowed-attr']={score:null,scoreDisplayMode:'error'};delete audits['label-content-name-mismatch'];assert.deepEqual(accessibilityAuditFailures(audits),['aria-allowed-attr','color-contrast','label-content-name-mismatch']);assert.deepEqual(accessibilityAuditFailures({}),requiredAccessibilityAudits);});
