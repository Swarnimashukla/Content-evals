// Ethos Content Reviewer — Figma plugin main thread
// Runs in Figma's sandbox (no DOM, no network). Communicates with ui.html via postMessage.

figma.showUI(__html__, {
  width: 400,
  height: 620,
  title: "Ethos Content Reviewer",
  themeColors: true,
});

figma.notify("Ethos Reviewer loaded", { timeout: 2000 });

// ── Text node extraction ──────────────────────────────────────────────────────

function getTextNodes(nodes, parentName) {
  var result = [];
  for (var i = 0; i < nodes.length; i++) {
    var node = nodes[i];
    if (node.type === "TEXT") {
      result.push({
        id: node.id,
        name: node.name,
        characters: node.characters,
        parentName: parentName || (node.parent && node.parent.name) || "",
      });
    } else if (node.children) {
      var children = getTextNodes(node.children, node.name);
      for (var j = 0; j < children.length; j++) {
        result.push(children[j]);
      }
    }
  }
  return result;
}

// ── Font loading (handles mixed-font nodes) ───────────────────────────────────

async function loadNodeFonts(node) {
  var fontsToLoad = new Set();
  if (node.fontName !== figma.mixed) {
    fontsToLoad.add(JSON.stringify(node.fontName));
  } else {
    for (var i = 0; i < node.characters.length; i++) {
      var font = node.getRangeFontName(i, i + 1);
      if (font !== figma.mixed) {
        fontsToLoad.add(JSON.stringify(font));
      }
    }
  }
  var fontList = Array.from(fontsToLoad);
  var promises = [];
  for (var i = 0; i < fontList.length; i++) {
    promises.push(figma.loadFontAsync(JSON.parse(fontList[i])));
  }
  await Promise.all(promises);
}

// ── Selection helpers ─────────────────────────────────────────────────────────

function sendSelection() {
  var selection = figma.currentPage.selection;
  var textNodes = getTextNodes(selection, null);
  figma.notify("Found " + textNodes.length + " text nodes", { timeout: 2000 });
  figma.ui.postMessage({
    type: "SELECTION_CHANGED",
    textNodes: textNodes,
    selectionCount: selection.length,
    hasSelection: selection.length > 0,
  });
}

// Send selection on every change
figma.on("selectionchange", sendSelection);

// Send initial selection after UI has had time to load
setTimeout(function() { sendSelection(); }, 300);
setTimeout(function() { sendSelection(); }, 900);

// ── Message handler ───────────────────────────────────────────────────────────

figma.ui.onmessage = async function(msg) {
  if (msg.type === "READY") {
    sendSelection();
    return;
  }

  if (msg.type === "APPLY_FIX") {
    try {
      var node = await figma.getNodeByIdAsync(msg.nodeId);
      if (!node || node.type !== "TEXT") {
        figma.ui.postMessage({ type: "FIX_ERROR", nodeId: msg.nodeId, error: "Node not found" });
        return;
      }
      await loadNodeFonts(node);
      node.characters = msg.correctedText;
      figma.ui.postMessage({ type: "FIX_APPLIED", nodeId: msg.nodeId });
      figma.notify("✓ Text updated", { timeout: 2000 });
    } catch (err) {
      figma.ui.postMessage({ type: "FIX_ERROR", nodeId: msg.nodeId, error: err.message });
      figma.notify("Could not update text — " + err.message, { error: true });
    }
  }

  if (msg.type === "FOCUS_NODE") {
    var focusNode = await figma.getNodeByIdAsync(msg.nodeId);
    if (focusNode) {
      figma.currentPage.selection = [focusNode];
      figma.viewport.scrollAndZoomIntoView([focusNode]);
    }
  }

  if (msg.type === "CLOSE") {
    figma.closePlugin();
  }
};
