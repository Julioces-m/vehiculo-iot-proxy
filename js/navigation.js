const routes = new Set(["control", "monitoreo", "administracion"]);

export function startNavigation(onChange) {
  const render = () => {
    const match = location.hash.match(/^#\/(control|monitoreo|administracion)(?:\/([a-z-]+))?$/);
    const route = match && routes.has(match[1]) ? match[1] : "control";
    const section = route === "administracion" ? match?.[2] : undefined;

    if (!match || (route !== "administracion" && match[2])) {
      history.replaceState(history.state, "", `#/${route}`);
    }

    for (const view of document.querySelectorAll("[data-view]")) {
      view.hidden = view.dataset.view !== route;
    }
    for (const link of document.querySelectorAll("[data-route]")) {
      if (link.dataset.route === route) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    onChange(route, section);
  };

  window.addEventListener("hashchange", render);
  render();
}
