// Runs inside Figma. It exports the selected screens and hands them to ui.html, which sends them to Charcha on this computer.
const SCREEN_TYPES = ["FRAME", "COMPONENT", "INSTANCE"];
const MAX_WIDTH = 900; // Sharp enough for small text. Charcha shrinks larger images anyway.

/** The chosen screens. Choosing a section means every screen in it. */
function chosen() {
  const found = figma.currentPage.selection.flatMap((n) => (n.type === "SECTION" ? n.children : [n]));
  return inOrder([...new Map(found.filter((n) => SCREEN_TYPES.includes(n.type) && n.visible).map((n) => [n.id, n])).values()]);
}

/** Reading order: left to right, then the next row. Screens count as one row if they overlap by half their height. */
function inOrder(nodes) {
  const placed = nodes.map((node) => ({ node, box: node.absoluteBoundingBox || { x: node.x, y: node.y, width: node.width, height: node.height } }));
  const rows = [];
  for (const p of placed.sort((a, b) => a.box.y - b.box.y)) {
    const row = rows.find(([first]) => p.box.y < first.box.y + first.box.height / 2);
    if (row) row.push(p); else rows.push([p]);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.box.x - b.box.x).map((p) => p.node));
}

function title(nodes) {
  const parents = new Set(nodes.map((n) => n.parent));
  const [only] = parents;
  return parents.size === 1 && only && only.type === "SECTION" ? only.name : figma.currentPage.name;
}

const show = () => { const nodes = chosen(); figma.ui.postMessage({ type: "selection", names: nodes.map((n) => n.name) }); };

figma.showUI(__html__, { width: 340, height: 460 });
figma.on("selectionchange", show);
figma.clientStorage.getAsync("code").then((code) => { figma.ui.postMessage({ type: "code", code: code || "" }); show(); });

figma.ui.onmessage = async (message) => {
  if (message.type === "code") await figma.clientStorage.setAsync("code", message.code);
  if (message.type === "open") figma.openExternal(message.url);
  if (message.type === "export") {
    try {
      const nodes = chosen(), screens = [];
      for (const node of nodes) {
        const constraint = node.width * 2 > MAX_WIDTH ? { type: "WIDTH", value: MAX_WIDTH } : { type: "SCALE", value: 2 };
        screens.push(await node.exportAsync({ format: "PNG", constraint }));
        figma.ui.postMessage({ type: "progress", done: screens.length, of: nodes.length });
      }
      figma.ui.postMessage({ type: "screens", title: title(nodes), screens });
    } catch (error) {
      figma.ui.postMessage({ type: "failed", message: `Figma could not export the screens: ${error.message || error}` });
    }
  }
};
