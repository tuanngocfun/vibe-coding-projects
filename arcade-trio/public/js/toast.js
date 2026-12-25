const TOAST_MS = 3600;

/** One quiet notice at a time, clear of the playfield's centre. */
export function createToaster() {
  const host = document.createElement("div");
  host.className = "toast-host";
  host.setAttribute("role", "status");
  document.body.appendChild(host);
  const queue = [];
  let showing = false;

  function next() {
    const token = queue.shift();
    if (!token) {
      showing = false;
      return;
    }
    showing = true;
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.dataset.game = token.game;
    toast.innerHTML = `<span class="token-coin is-earned" aria-hidden="true">${token.stamp}</span><span class="toast-text"><small>Token earned</small><strong>${token.name}</strong></span>`;
    host.replaceChildren(toast);
    setTimeout(() => {
      toast.classList.add("is-leaving");
      setTimeout(() => {
        toast.remove();
        next();
      }, 240);
    }, TOAST_MS);
  }

  return {
    showToken(token) {
      queue.push(token);
      if (!showing) next();
    }
  };
}
