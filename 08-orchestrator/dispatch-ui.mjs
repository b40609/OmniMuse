// Shared by the owner and member pages. Keep the same key after a lost reply.
export const dispatchScript = `
  async function sendTask(form, body) {
    const signature = JSON.stringify(body);
    if (form.pendingTask?.signature !== signature) {
      form.pendingTask = { signature, id: crypto.randomUUID() };
    }
    const pending = form.pendingTask;
    const result = await api('/tasks', 'POST', { ...body, idempotencyKey: pending.id });
    if (form.pendingTask === pending) form.pendingTask = null;
    return result;
  }

  function appendBlockers(list, attention) {
    for (const b of attention.blockers || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'row-item';
      btn.textContent = b.title + ' · ' + b.reason + '。' + b.nextStep;
      btn.onclick = () => {
        state.taskFilter = 'all';
        renderTasks();
        switchTab('tasks');
        focusTask(b.taskId);
      };
      list.append(btn);
    }
  }
`;
