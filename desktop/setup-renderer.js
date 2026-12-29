(() => {
  const bridge = window.myFinHubDesktop;
  const status = document.getElementById('status');
  const retry = document.getElementById('retry');
  const progress = document.getElementById('progress-bar');
  const progressShell = progress?.parentElement;
  const diagnosticPanel = document.getElementById('diagnostic-panel');
  const diagnosticCode = document.getElementById('diagnostic-code');
  const diagnosticStage = document.getElementById('diagnostic-stage');
  const diagnosticMessage = document.getElementById('diagnostic-message');
  const diagnosticDetail = document.getElementById('diagnostic-detail');
  const copyDiagnostics = document.getElementById('copy-diagnostics');

  const setStatus = (message, kind = '') => {
    if (status.textContent !== message) status.textContent = message;
    status.className = `status ${kind}`.trim();
  };

  // Native disabled controls can drop keyboard focus during async work.
  // Restore it on completion only when the user has not moved elsewhere.
  const beginAction = (button) => {
    const restoreFocus = document.activeElement === button;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    return (enable = true) => {
      button.removeAttribute('aria-busy');
      if (!enable) return;
      button.disabled = false;
      if (restoreFocus && (document.activeElement === document.body || document.activeElement === button)) {
        button.focus({ preventScroll: true });
      }
    };
  };

  const renderDiagnostic = (error) => {
    if (!diagnosticPanel) return;
    if (!error) {
      diagnosticPanel.hidden = true;
      return;
    }
    diagnosticPanel.hidden = false;
    diagnosticCode.textContent = String(error.code || 'DESKTOP_STARTUP_FAILED');
    diagnosticStage.textContent = String(error.stage || 'startup');
    diagnosticMessage.textContent = String(error.message || 'Η εκκίνηση απέτυχε.');
    diagnosticDetail.textContent = String(error.detail || 'Δεν υπάρχει επιπλέον ασφαλές diagnostic detail.');
  };

  const applyState = (state) => {
    if (!state) return;
    const numeric = Math.max(0, Math.min(100, Number(state.progress) || 0));
    if (progress) progress.style.width = `${numeric}%`;
    if (progressShell) progressShell.setAttribute('aria-valuenow', String(numeric));
    renderDiagnostic(state.error);
    if (state.error) setStatus(`${state.error.message} Κωδικός: ${state.error.code}`, 'error');
    else if (state.message) setStatus(state.message, numeric >= 100 ? 'ok' : '');
  };

  if (!bridge) {
    retry.disabled = true;
    copyDiagnostics.disabled = true;
    setStatus('Η ασφαλής desktop γέφυρα δεν είναι διαθέσιμη.', 'error');
    renderDiagnostic({ code: 'DESKTOP_BRIDGE_UNAVAILABLE', stage: 'recovery-ui', message: 'Η desktop γέφυρα δεν φορτώθηκε.', detail: 'Κλείσε και άνοιξε ξανά το MyFinHub.' });
    return;
  }

  const unsubscribe = bridge.onStartupProgress?.((state) => applyState(state));
  window.addEventListener('beforeunload', () => unsubscribe?.(), { once: true });

  bridge.getRecoveryState().then((state) => applyState(state)).catch((error) => {
    setStatus('Δεν ήταν δυνατή η φόρτωση της κατάστασης εκκίνησης.', 'error');
    renderDiagnostic({ code: 'RECOVERY_STATE_LOAD_FAILED', stage: 'recovery-ui', message: 'Η φόρτωση της κατάστασης εκκίνησης απέτυχε.', detail: String(error?.message || '') });
  });

  retry.addEventListener('click', async () => {
    const finish = beginAction(retry);
    let succeeded = false;
    renderDiagnostic(null);
    setStatus('Νέα προσπάθεια εκκίνησης…');
    try {
      const result = await bridge.retryStartup();
      if (!result?.ok) {
        applyState({ progress: 8, message: result?.error?.message || 'Η νέα προσπάθεια απέτυχε.', error: result?.error });
        return;
      }
      succeeded = true;
      setStatus('Η εκκίνηση ολοκληρώθηκε.', 'ok');
    } catch (error) {
      renderDiagnostic({ code: 'DESKTOP_RETRY_FAILED', stage: 'recovery-ui', message: 'Η νέα προσπάθεια εκκίνησης δεν ολοκληρώθηκε.', detail: String(error?.message || '') });
      setStatus('Η νέα προσπάθεια απέτυχε. Τα διαγνωστικά παραμένουν διαθέσιμα.', 'error');
    } finally {
      finish(!succeeded);
    }
  });

  copyDiagnostics?.addEventListener('click', async () => {
    const finish = beginAction(copyDiagnostics);
    try {
      const result = await bridge.copyStartupDiagnostics();
      setStatus(result?.ok ? 'Τα ασφαλή διαγνωστικά αντιγράφηκαν στο πρόχειρο.' : 'Δεν υπάρχουν διαγνωστικά για αντιγραφή.', result?.ok ? 'ok' : 'error');
    } catch {
      setStatus('Η αντιγραφή διαγνωστικών απέτυχε.', 'error');
    } finally {
      finish();
    }
  });
})();