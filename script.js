(() => {
  "use strict";

  const MAX_FILE_SIZE = 1024 * 1024;
  const HISTORY_KEY = "svg-to-xml-am-history-v1";
  let selectedFile = null;
  let selectedMode = "xml";
  let outputText = "";
  let outputFilename = "converted.xml";

  const $ = (id) => document.getElementById(id);
  const fileInput = $("fileInput");
  const dropzone = $("dropzone");
  const convertButton = $("convertButton");
  const result = $("result");
  const message = $("message");

  function showMessage(text) {
    message.textContent = text;
  }

  function setFile(file) {
    showMessage("");
    result.hidden = true;
    outputText = "";

    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".svg")) {
      selectedFile = null;
      showMessage("File harus berekstensi .svg.");
      updateFileLabel();
      return;
    }
    if (file.size === 0) {
      selectedFile = null;
      showMessage("File kosong.");
      updateFileLabel();
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      selectedFile = null;
      showMessage("Ukuran file maksimal 1 MB.");
      updateFileLabel();
      return;
    }

    selectedFile = file;
    updateFileLabel();
  }

  function updateFileLabel() {
    $("fileName").textContent = selectedFile ? selectedFile.name : "Drop your SVG here";
    $("fileInfo").textContent = selectedFile
      ? `${(selectedFile.size / 1024).toFixed(1)} KB · Siap dikonversi`
      : "atau klik untuk memilih file · SVG saja";
    convertButton.disabled = !selectedFile;
  }

  function isSafeLocalReference(value) {
    return value.trim().startsWith("#");
  }

  function sanitizeSvg(source) {
    if (source.length > MAX_FILE_SIZE) throw new Error("Ukuran isi SVG melebihi batas 1 MB.");
    if (/<!DOCTYPE|<!ENTITY/i.test(source)) {
      throw new Error("DOCTYPE dan ENTITY tidak diperbolehkan.");
    }

    const parser = new DOMParser();
    const doc = parser.parseFromString(source, "image/svg+xml");
    if (doc.querySelector("parsererror")) {
      throw new Error("File SVG tidak valid atau rusak.");
    }

    const root = doc.documentElement;
    if (!root || root.localName.toLowerCase() !== "svg") {
      throw new Error("Elemen utama file harus berupa <svg>.");
    }

    const blockedTags = new Set([
      "script", "foreignObject", "iframe", "object", "embed",
      "audio", "video", "canvas"
    ]);

    for (const element of Array.from(root.querySelectorAll("*"))) {
      if (blockedTags.has(element.localName)) {
        element.remove();
        continue;
      }

      for (const attr of Array.from(element.attributes)) {
        const name = attr.name.toLowerCase();
        const value = attr.value.trim();

        if (name.startsWith("on")) {
          element.removeAttribute(attr.name);
          continue;
        }

        if (name === "href" || name.endsWith(":href")) {
          if (!isSafeLocalReference(value)) element.removeAttribute(attr.name);
          continue;
        }

        if (name === "style" &&
            (/url\s*\(/i.test(value) || /expression\s*\(/i.test(value) || /@import/i.test(value))) {
          element.removeAttribute(attr.name);
          continue;
        }

        if (/javascript:|vbscript:|data:text\/html/i.test(value)) {
          element.removeAttribute(attr.name);
        }
      }
    }

    root.querySelectorAll("style").forEach((node) => node.remove());
    for (const node of Array.from(doc.childNodes)) {
      if (node.nodeType === Node.PROCESSING_INSTRUCTION_NODE) node.remove();
    }

    return new XMLSerializer().serializeToString(root);
  }

  function makeXml(svgText, mode) {
    if (mode === "xml") {
      return `<?xml version="1.0" encoding="UTF-8"?>\n${svgText}\n`;
    }

    // This wrapper is an experimental handoff, not Alight Motion's native project format.
    const parser = new DOMParser();
    const svgDoc = parser.parseFromString(svgText, "image/svg+xml");
    const doc = document.implementation.createDocument("", "am-svg-handoff", null);
    const root = doc.documentElement;

    root.setAttribute("format", "experimental");
    root.setAttribute("schema", "svg-to-xml-am/1");
    root.setAttribute("target", "Alight Motion");
    root.setAttribute("compatibility", "unverified");

    const notice = doc.createElement("notice");
    notice.textContent = "Experimental SVG handoff container. This is not an official Alight Motion project file.";
    root.appendChild(notice);

    const asset = doc.createElement("asset");
    asset.setAttribute("type", "image/svg+xml");
    asset.setAttribute("source", "sanitized-svg");
    asset.appendChild(doc.importNode(svgDoc.documentElement, true));
    root.appendChild(asset);

    return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(doc)}\n`;
  }

  function getHistory() {
    try {
      const value = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  }

  function saveHistory(item) {
    const items = [item, ...getHistory()].slice(0, 12);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(items));
    } catch {
      showMessage("Konversi berhasil, tetapi browser tidak dapat menyimpan riwayat lokal.");
    }
    renderHistory();
  }

  function renderHistory() {
    const list = $("historyList");
    const items = getHistory();
    list.replaceChildren();

    if (!items.length) {
      const empty = document.createElement("div");
      empty.className = "empty-history";
      empty.textContent = "Belum ada konversi. Hasil konversimu akan muncul di sini.";
      list.appendChild(empty);
      return;
    }

    for (const item of items) {
      const row = document.createElement("div");
      row.className = "history-row";

      const icon = document.createElement("div");
      icon.className = "history-file";
      icon.textContent = "S";

      const meta = document.createElement("div");
      meta.className = "history-meta";
      const name = document.createElement("b");
      name.textContent = item.name;
      const date = document.createElement("small");
      date.textContent = item.date;
      meta.append(name, date);

      const mode = document.createElement("span");
      mode.className = "history-mode";
      mode.textContent = item.mode === "am" ? "AM HANDOFF" : "XML";

      row.append(icon, meta, mode);
      list.appendChild(row);
    }
  }

  document.querySelectorAll(".mode-button").forEach((button) => {
    button.addEventListener("click", () => {
      selectedMode = button.dataset.mode;
      document.querySelectorAll(".mode-button").forEach((item) => {
        item.classList.toggle("selected", item === button);
      });
      $("modeWarning").hidden = selectedMode !== "am";
      result.hidden = true;
      outputText = "";
      showMessage("");
    });
  });

  dropzone.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => {
    setFile(fileInput.files && fileInput.files[0]);
  });

  ["dragenter", "dragover"].forEach((eventName) => {
    dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropzone.classList.add("dragging");
    });
  });
  ["dragleave", "drop"].forEach((eventName) => {
    dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropzone.classList.remove("dragging");
    });
  });
  dropzone.addEventListener("drop", (event) => {
    const file = event.dataTransfer && event.dataTransfer.files[0];
    setFile(file);
  });

  convertButton.addEventListener("click", async () => {
    if (!selectedFile) return;
    convertButton.disabled = true;
    convertButton.textContent = "CONVERTING...";
    showMessage("");

    try {
      const source = await selectedFile.text();
      const safeSvg = sanitizeSvg(source);
      outputText = makeXml(safeSvg, selectedMode);
      const base = selectedFile.name.replace(/\.svg$/i, "");
      outputFilename = base + (selectedMode === "am" ? ".am-handoff.xml" : ".xml");

      $("resultName").textContent = outputFilename;
      $("preview").textContent = outputText.length > 5000
        ? outputText.slice(0, 5000) + "\\n... preview dipotong ..."
        : outputText;
      result.hidden = false;

      saveHistory({
        name: selectedFile.name,
        mode: selectedMode,
        date: new Date().toLocaleString("id-ID")
      });
    } catch (error) {
      outputText = "";
      result.hidden = true;
      showMessage(error instanceof Error ? error.message : "Konversi gagal.");
    } finally {
      convertButton.disabled = !selectedFile;
      convertButton.innerHTML = 'CONVERT NOW <span>→</span>';
    }
  });

  $("downloadButton").addEventListener("click", () => {
    if (!outputText) return;
    const blob = new Blob([outputText], { type: "application/xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = outputFilename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  $("clearHistory").addEventListener("click", () => {
    localStorage.removeItem(HISTORY_KEY);
    renderHistory();
  });

  $("menuButton").addEventListener("click", () => {
    $("sidebar").classList.toggle("open");
  });

  document.querySelectorAll(".side-link, .mobile-nav a").forEach((link) => {
    link.addEventListener("click", () => $("sidebar").classList.remove("open"));
  });

  updateFileLabel();
  renderHistory();
})();
