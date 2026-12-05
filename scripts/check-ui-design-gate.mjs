#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import process from "node:process";

class CliConfig {
  static parse(argv) {
    const config = {
      root: process.cwd(),
      smokeHtml: "docs/handbook/ui/smoke-prototype.html",
      smokeJs: "docs/handbook/assets/ui-smoke-prototype.js",
      styleCss: "docs/handbook/assets/ui-style-guide.css",
      smokeCss: "docs/handbook/assets/ui-smoke-prototype.css",
      runtimeUiDir: "src/ui",
      runtimeStyleDir: "src/ui/styles",
      uiDir: "docs/handbook/ui",
      format: "text",
      failOnOpen: false,
      smokeOnly: false,
      maxFindings: 200
    };

    for (let i = 0; i < argv.length; i += 1) {
      const arg = argv[i];
      if (arg === "--root") config.root = argv[++i];
      else if (arg === "--smoke-html") config.smokeHtml = argv[++i];
      else if (arg === "--smoke-js") config.smokeJs = argv[++i];
      else if (arg === "--style-css") config.styleCss = argv[++i];
      else if (arg === "--smoke-css") config.smokeCss = argv[++i];
      else if (arg === "--runtime-ui-dir") config.runtimeUiDir = argv[++i];
      else if (arg === "--runtime-style-dir") config.runtimeStyleDir = argv[++i];
      else if (arg === "--ui-dir") config.uiDir = argv[++i];
      else if (arg === "--format") config.format = argv[++i];
      else if (arg === "--fail-on-open") config.failOnOpen = true;
      else if (arg === "--smoke-only") config.smokeOnly = true;
      else if (arg === "--max-findings") config.maxFindings = Number(argv[++i]);
      else if (arg === "--help" || arg === "-h") {
        CliConfig.printHelp();
        process.exit(0);
      } else {
        throw new Error(`Unknown argument: ${arg}`);
      }
    }

    if (!["text", "json"].includes(config.format)) {
      throw new Error("--format must be text or json");
    }
    if (!Number.isFinite(config.maxFindings) || config.maxFindings <= 0) {
      throw new Error("--max-findings must be a positive number");
    }
    return config;
  }

  static printHelp() {
    console.log(`UI design gate

Usage:
  node scripts/check-ui-design-gate.mjs [options]

Options:
  --root <path>          Repository root. Defaults to cwd.
  --smoke-html <path>    Smoke prototype HTML truth surface.
  --smoke-js <path>      Smoke prototype interaction script.
  --style-css <path>     Style-guide CSS to compare with smoke.
  --smoke-css <path>     Smoke prototype CSS projection.
  --runtime-ui-dir <path> Runtime UI source directory. Defaults to src/ui.
  --runtime-style-dir <path> Runtime UI SCSS directory. Defaults to src/ui/styles.
  --ui-dir <path>        UI handbook HTML directory. Defaults to docs/handbook/ui.
  --format text|json     Output format. Defaults to text.
  --fail-on-open         Exit 1 when open findings exist.
  --smoke-only           Check only the smoke truth surface.
  --max-findings <n>     Maximum findings to print. Defaults to 200.
`);
  }
}

class SourceFile {
  constructor(root, relativePath) {
    this.root = root;
    this.relativePath = relativePath;
    this.absolutePath = path.resolve(root, relativePath);
    this.text = fs.readFileSync(this.absolutePath, "utf8");
    this.lines = this.text.split(/\r?\n/);
  }
}

class CssTokenRegistry {
  constructor(source) {
    this.source = source;
    this.tokens = new Map();
    this.rootRanges = CssTokenRegistry.findRootRanges(source.lines);
    this.extractTokens();
  }

  static findRootRanges(lines) {
    const ranges = [];
    let inRoot = false;
    let depth = 0;
    let start = -1;

    lines.forEach((line, index) => {
      if (!inRoot && /:root\s*\{/.test(line)) {
        inRoot = true;
        start = index + 1;
        depth = 0;
      }
      if (!inRoot) return;
      for (const char of line) {
        if (char === "{") depth += 1;
        if (char === "}") depth -= 1;
      }
      if (inRoot && depth <= 0 && line.includes("}")) {
        ranges.push({ start, end: index + 1 });
        inRoot = false;
        depth = 0;
      }
    });

    return ranges;
  }

  isInsideRoot(lineNumber) {
    return this.rootRanges.some((range) => lineNumber >= range.start && lineNumber <= range.end);
  }

  extractTokens() {
    this.linesInRoot().forEach(({ line, lineNumber }) => {
      const match = line.match(/--([a-zA-Z0-9_-]+)\s*:\s*([^;]+);/);
      if (!match) return;
      this.tokens.set(`--${match[1]}`, {
        name: `--${match[1]}`,
        value: match[2].trim(),
        line: lineNumber
      });
    });
  }

  linesInRoot() {
    const rows = [];
    this.rootRanges.forEach((range) => {
      for (let lineNumber = range.start; lineNumber <= range.end; lineNumber += 1) {
        rows.push({ line: this.source.lines[lineNumber - 1], lineNumber });
      }
    });
    return rows;
  }
}

class Finding {
  constructor({ id, severity, category, file, line, message, evidence, fix }) {
    this.id = id;
    this.status = "open";
    this.severity = severity;
    this.category = category;
    this.file = file;
    this.line = line;
    this.message = message;
    this.evidence = evidence;
    this.fix = fix;
  }
}

class UiDesignGate {
  constructor(config) {
    this.config = config;
    this.smokeHtmlSource = new SourceFile(config.root, config.smokeHtml);
    this.smokeJsSource = new SourceFile(config.root, config.smokeJs);
    this.styleSource = config.smokeOnly ? null : new SourceFile(config.root, config.styleCss);
    this.smokeSource = new SourceFile(config.root, config.smokeCss);
    this.styleTokens = this.styleSource ? new CssTokenRegistry(this.styleSource) : null;
    this.smokeTokens = new CssTokenRegistry(this.smokeSource);
    this.runtimeSources = this.loadRuntimeSources();
    this.findings = [];
  }

  run() {
    this.checkSmokeHtmlContract();
    this.checkSmokeInteractionContract();
    this.checkRequiredTokens();
    this.checkTokenParity();
    this.checkTypographyAliasSemantics();
    this.checkAllowedFontSizeTokens();
    this.checkCssFontSizeScale();
    this.checkUiHtmlFontSizeScale();
    this.checkSmokeRoleTypography();
    this.checkStyleGuideRoleTypography();
    this.checkSmokeComponentLayout();
    this.scanSmokeTypography();
    this.checkRuntimeUiRegressionContract();
    this.checkRuntimeRowPrimitiveOwnership();
    return this.result();
  }

  loadRuntimeSources() {
    const files = [];
    const styleDir = path.resolve(this.config.root, this.config.runtimeStyleDir);
    if (fs.existsSync(styleDir)) {
      for (const name of fs.readdirSync(styleDir)) {
        if (name.endsWith(".scss")) files.push(path.join(this.config.runtimeStyleDir, name));
      }
    }

    const containersSection = path.join(this.config.runtimeUiDir, "ContainersSection.js");
    if (fs.existsSync(path.resolve(this.config.root, containersSection))) {
      files.push(containersSection);
    }

    return files.map((file) => new SourceFile(this.config.root, file));
  }

  requiredTokens() {
    return [
      "--font-family-ui",
      "--font-family-mono",
      "--font-size-ui",
      "--font-size-title",
      "--font-size-label",
      "--font-size-meta",
      "--font-size-code",
      "--text-title",
      "--text-label",
      "--text-md",
      "--text-sm",
      "--text-xs",
      "--text-nav",
      "--font-weight-regular",
      "--font-weight-medium",
      "--font-weight-semibold",
      "--font-weight-bold",
      "--line-height-ui",
      "--line-height-tight",
      "--letter-spacing-ui",
      "--popup-width",
      "--control-height",
      "--row-height",
      "--row-gap",
      "--row-action-gap",
      "--row-pad-y",
      "--row-pad-x",
      "--local-action-height",
      "--rule-row-height",
      "--row-action-size",
      "--row-action-icon",
      "--row-icon-box",
      "--row-icon-size",
      "--nav-icon-size"
    ];
  }

  checkRequiredTokens() {
    for (const token of this.requiredTokens()) {
      for (const [owner, registry, source] of this.tokenOwners()) {
        if (registry.tokens.has(token)) continue;
        this.addFinding({
          id: `TOKEN-MISSING:${owner}:${token}`,
          severity: token.startsWith("--font") || token.startsWith("--line") || token.startsWith("--letter") ? "P1" : "P2",
          category: "token",
          file: source.relativePath,
          line: 1,
          message: `${owner} CSS is missing required token ${token}`,
          evidence: ":root does not define this canonical design token",
          fix: `Define ${token} in :root and consume it from component rules.`
        });
      }
    }
  }

  checkTokenParity() {
    if (this.config.smokeOnly) return;
    const names = new Set([...this.styleTokens.tokens.keys(), ...this.smokeTokens.tokens.keys()]);
    for (const name of names) {
      const style = this.styleTokens.tokens.get(name);
      const smoke = this.smokeTokens.tokens.get(name);
      if (!style || !smoke) continue;
      if (UiDesignGate.normalizeCssValue(style.value) === UiDesignGate.normalizeCssValue(smoke.value)) continue;
      this.addFinding({
        id: `TOKEN-DRIFT:${name}`,
        severity: "P1",
        category: "token",
        file: this.styleSource.relativePath,
        line: style.line,
        message: `Style-guide token ${name} differs from smoke truth token`,
        evidence: `smoke=${smoke.value}; style=${style.value}`,
        fix: "Update the style-guide token to mirror the smoke prototype, or intentionally change the smoke truth first."
      });
    }
  }

  typographyAliasRules() {
    return [
      { token: "--text-title", value: "var(--font-size-title)", role: "title text alias" },
      { token: "--text-label", value: "var(--font-size-label)", role: "primary label alias" },
      { token: "--text-md", value: "var(--font-size-ui)", role: "normal UI text alias" },
      { token: "--text-sm", value: "var(--font-size-small)", role: "small helper text alias" },
      { token: "--text-xs", value: "var(--font-size-meta)", role: "meta text alias" },
      { token: "--text-nav", value: "var(--font-size-ui)", role: "navigation label alias" }
    ];
  }

  checkTypographyAliasSemantics() {
    for (const rule of this.typographyAliasRules()) {
      for (const [owner, registry, source] of this.tokenOwners()) {
        const record = registry.tokens.get(rule.token);
        if (record && UiDesignGate.normalizeCssValue(record.value) === rule.value) continue;
        this.addFinding({
          id: `TYPOGRAPHY-ALIAS:${owner}:${rule.token}`,
          severity: "P1",
          category: "typography",
          file: source.relativePath,
          line: record?.line || 1,
          message: `${owner} ${rule.token} does not map to the canonical ${rule.role}`,
          evidence: record ? `${rule.token}: ${record.value}` : `${rule.token} missing`,
          fix: `Set ${rule.token} to ${rule.value}.`
        });
      }
    }
  }

  allowedFontSizes() {
    return new Set(["13px", "15px", "17px"]);
  }

  fontSizeTokens() {
    return [
      "--font-size-title",
      "--font-size-small",
      "--font-size-ui",
      "--font-size-label",
      "--font-size-meta",
      "--font-size-code"
    ];
  }

  checkAllowedFontSizeTokens() {
    const allowed = this.allowedFontSizes();
    for (const token of this.fontSizeTokens()) {
      for (const [owner, registry, source] of this.tokenOwners()) {
        const record = registry.tokens.get(token);
        if (!record) continue;
        const value = UiDesignGate.normalizeCssValue(record.value);
        if (allowed.has(value)) continue;
        this.addFinding({
          id: `FONT-SIZE-SCALE:${owner}:${token}`,
          severity: "P1",
          category: "typography",
          file: source.relativePath,
          line: record.line,
          message: `${owner} token ${token} is outside the 13/15/17 typography scale`,
          evidence: `${token}: ${record.value}`,
          fix: "Use only 13px, 15px, or 17px for font-size tokens."
        });
      }
    }
  }

  checkCssFontSizeScale() {
    const allowed = this.allowedFontSizes();
    const sources = [[this.smokeSource, this.smokeTokens]];
    if (!this.config.smokeOnly) sources.push([this.styleSource, this.styleTokens]);

    for (const [source, registry] of sources) {
      source.lines.forEach((line, index) => {
        const lineNumber = index + 1;
        if (registry.isInsideRoot(lineNumber)) return;

        for (const match of line.matchAll(/font-size\s*:\s*([^;]+)/g)) {
          const value = UiDesignGate.normalizeCssValue(match[1]);
          if (value.startsWith("var(")) continue;
          if (allowed.has(value)) continue;
          this.addFinding({
            id: `FONT-SIZE-SCALE:${source.relativePath}:${lineNumber}`,
            severity: "P1",
            category: "typography",
            file: source.relativePath,
            line: lineNumber,
            message: "CSS font-size must use the 13/15/17 typography scale",
            evidence: `font-size: ${value}`,
            fix: "Use a typography variable that resolves to 13px, 15px, or 17px."
          });
        }
      });
    }
  }

  checkUiHtmlFontSizeScale() {
    for (const relativePath of this.uiHtmlFiles()) {
      const source = new SourceFile(this.config.root, relativePath);
      source.lines.forEach((line, index) => {
        this.checkFontSizeScaleLine(source, line, index + 1);
      });
    }
  }

  uiHtmlFiles() {
    const uiDir = path.resolve(this.config.root, this.config.uiDir);
    if (!fs.existsSync(uiDir)) return [];

    return fs
      .readdirSync(uiDir)
      .filter((name) => name.endsWith(".html"))
      .map((name) => path.join(this.config.uiDir, name));
  }

  checkFontSizeScaleLine(source, line, lineNumber) {
    const allowed = this.allowedFontSizes();
    const checks = [
      ["font-size", /font-size\s*:\s*([0-9.]+(?:px|rem|em))/g],
      ["font shorthand", /(^|[^-])font\s*:\s*([0-9.]+(?:px|rem|em))/g]
    ];

    for (const [label, pattern] of checks) {
      for (const match of line.matchAll(pattern)) {
        const value = UiDesignGate.normalizeCssValue(match[match.length - 1]);
        if (allowed.has(value)) continue;
        this.addFinding({
          id: `FONT-SIZE-SCALE:${source.relativePath}:${lineNumber}:${label}`,
          severity: "P1",
          category: "typography",
          file: source.relativePath,
          line: lineNumber,
          message: "UI handbook HTML font size must use the 13/15/17 typography scale",
          evidence: `${label}: ${value}`,
          fix: "Use a typography variable or a literal 13px, 15px, or 17px."
        });
      }
    }
  }

  roleTypographyRules() {
    return [
      { selector: "body", property: "font", value: "var(--font-weight-regular) var(--font-size-ui)/var(--line-height-ui) var(--font-family-ui)", role: "smoke UI base text" },
      { selector: ".title", property: "font-size", value: "var(--text-title)", role: "title text" },
      { selector: ".rule-pattern", property: "font-size", value: "var(--text-md)", role: "primary row text" },
      { selector: ".btn", property: "font-size", value: "var(--text-md)", role: "primary action text" },
      { selector: ".field", property: "font-size", value: "var(--text-md)", role: "form field text" },
      { selector: ".select", property: "font-size", value: "var(--text-md)", role: "form control text" },
      { selector: ".secondary", property: "font-size", value: "var(--text-md)", role: "secondary action text" },
      { selector: ".sub", property: "font-size", value: "var(--text-xs)", role: "secondary row text" },
      { selector: ".settings-title", property: "font-size", value: "var(--text-xs)", role: "group label text" },
      { selector: ".nav-item", property: "font-size", value: "var(--text-nav)", role: "navigation label text" }
    ];
  }

  tokenOwners() {
    const owners = [["smoke", this.smokeTokens, this.smokeSource]];
    if (!this.config.smokeOnly) owners.push(["style", this.styleTokens, this.styleSource]);
    return owners;
  }

  checkSmokeHtmlContract() {
    const mustContain = [
      {
        id: "SMOKE-HTML:title",
        needle: "<title>containTAB UI Smoke Prototype</title>",
        message: "Smoke HTML title is the UI truth surface identity"
      },
      {
        id: "SMOKE-HTML:stylesheet",
        needle: '<link rel="stylesheet" href="../assets/ui-smoke-prototype.css">',
        message: "Smoke HTML must load the smoke CSS projection"
      },
      {
        id: "SMOKE-HTML:script",
        needle: '<script src="../assets/ui-smoke-prototype.js"></script>',
        message: "Smoke HTML must load the smoke interaction script"
      },
      {
        id: "SMOKE-HTML:phone",
        needle: '<main class="phone" aria-label="containTAB popup smoke prototype">',
        message: "Smoke shell must keep the popup-sized phone root"
      },
      {
        id: "SMOKE-HTML:rules-active",
        needle: '<div class="tab active" id="tab-rules">',
        message: "Rules tab is the first active smoke surface"
      },
      {
        id: "SMOKE-HTML:containers-tab",
        needle: '<div class="tab" id="tab-overview">',
        message: "Containers tab surface must remain addressable"
      },
      {
        id: "SMOKE-HTML:settings-tab",
        needle: '<div class="tab" id="tab-settings">',
        message: "Settings tab surface must remain addressable"
      },
      {
        id: "SMOKE-HTML:nav-badge",
        needle: '<span class="nav-badge" aria-label="6 rules">6</span>',
        message: "Rules count status belongs in the bottom nav badge"
      }
    ];

    mustContain.forEach((rule) => {
      if (this.smokeHtmlSource.text.includes(rule.needle)) return;
      this.addFinding({
        id: rule.id,
        severity: "P1",
        category: "smoke-html",
        file: this.smokeHtmlSource.relativePath,
        line: 1,
        message: rule.message,
        evidence: `missing ${rule.needle}`,
        fix: "Restore the smoke prototype anchor before changing downstream docs or implementation."
      });
    });

    const requiredIds = [
      "overview-main",
      "overview-search",
      "overview-list",
      "container-empty",
      "open-create-container",
      "create-container-page",
      "back-to-containers",
      "container-icon",
      "container-name",
      "container-lifetime-forever",
      "create-container",
      "edit-container-page",
      "back-from-container-edit",
      "edit-container-name",
      "edit-container-icon",
      "edit-container-lifetime-forever",
      "save-container-edit",
      "tab-rules",
      "rules-main",
      "rules-search",
      "rules-list",
      "rules-empty",
      "focus-add",
      "add-rule-page",
      "back-to-rules",
      "edit-rule-page",
      "back-from-rule-edit",
      "edit-rule-container",
      "save-rule",
      "import-rules-page",
      "back-from-rule-import",
      "rules-import-textarea",
      "confirm-rule-import",
      "tab-overview",
      "tab-settings",
      "delete-modal",
      "cancel-delete",
      "confirm-delete",
      "new-container",
      "new-host",
      "add-rule",
      "settings-import-rules",
      "container-mode-row",
      "lifetime-row"
    ];

    requiredIds.forEach((id) => {
      this.assertHtmlRegex(
        `SMOKE-ID:${id}`,
        new RegExp(`\\bid="${UiDesignGate.escapeRegex(id)}"`),
        `Smoke HTML is missing JS/contract anchor #${id}`,
        `id="${id}"`
      );
    });

    ["rules", "overview", "settings"].forEach((tab) => {
      this.assertHtmlRegex(
        `SMOKE-NAV:${tab}`,
        new RegExp(`\\bdata-tab="${tab}"`),
        `Bottom nav is missing data-tab="${tab}"`,
        `data-tab="${tab}"`
      );
    });

    [
      { id: "SMOKE-COUNT:container-row", pattern: /\bclass="[^"]*\bcontainer-row\b[^"]*"/g, minimum: 5 },
      { id: "SMOKE-COUNT:rule-row", pattern: /\bclass="[^"]*\brule-row\b[^"]*"/g, minimum: 6 },
      { id: "SMOKE-COUNT:setting-row", pattern: /\bclass="[^"]*\bsetting-row\b[^"]*"/g, minimum: 6 },
      { id: "SMOKE-COUNT:modal", pattern: /\bclass="[^"]*\bmodal\b[^"]*"/g, minimum: 1 },
      { id: "SMOKE-COUNT:bottom-nav", pattern: /\bclass="[^"]*\bnav-item\b[^"]*"/g, minimum: 3 }
    ].forEach((rule) => {
      this.assertHtmlCountAtLeast(rule);
    });
  }

  checkSmokeInteractionContract() {
    const forbidden = [
      {
        id: "SMOKE-JS:setInterval",
        pattern: /\bsetInterval\s*\(/,
        message: "Smoke prototype must not run periodic refresh logic"
      },
      {
        id: "SMOKE-JS:setTimeout",
        pattern: /\bsetTimeout\s*\(/,
        message: "Smoke prototype must not schedule delayed refresh logic"
      },
      {
        id: "SMOKE-JS:requestAnimationFrame",
        pattern: /\brequestAnimationFrame\s*\(/,
        message: "Smoke prototype must not run animation-loop refresh logic"
      },
      {
        id: "SMOKE-JS:location-reload",
        pattern: /\blocation\.reload\s*\(/,
        message: "Smoke prototype must not reload itself"
      },
      {
        id: "SMOKE-JS:location-write",
        pattern: /\b(?:window\.)?location\s*=/,
        message: "Smoke prototype must not navigate itself"
      },
      {
        id: "SMOKE-JS:document-write",
        pattern: /\bdocument\.write\s*\(/,
        message: "Smoke prototype must not rewrite the document"
      },
      {
        id: "SMOKE-JS:startup-rule-pill-rewrite",
        pattern: /^\s*syncRulePillIcons\(\);\s*$/,
        message: "Smoke prototype must not rewrite rule pill icons on startup"
      },
      {
        id: "SMOKE-JS:startup-rule-row-rewrite",
        pattern: /^\s*document\.querySelectorAll\("#rules-list \.rule-row"\)\.forEach\(syncRuleRow\);\s*$/,
        message: "Smoke prototype must not rewrite rule rows on startup"
      },
      {
        id: "SMOKE-JS:startup-icon-select-rewrite",
        pattern: /^\s*selectIconChoice\(list,\s*target\?\.value\s*\|\|\s*defaultContainerIcon\);\s*$/,
        message: "Smoke prototype must not rewrite icon choice state while binding startup handlers"
      },
      {
        id: "SMOKE-JS:startup-dataset-ready",
        pattern: /\bdataset\.(?:iconReady|comboReady)\b/,
        message: "Smoke prototype must not mark startup setup through visible DOM dataset state"
      }
    ];

    for (const rule of forbidden) {
      const match = this.findJsPattern(rule.pattern);
      if (!match) continue;
      this.addFinding({
        id: rule.id,
        severity: "P1",
        category: "smoke-js",
        file: this.smokeJsSource.relativePath,
        line: match.line,
        message: rule.message,
        evidence: match.text.trim(),
        fix: "Keep smoke interactions event-driven only; update HTML/CSS/JS explicitly instead of adding auto-refresh behavior."
      });
    }

    const switchStartupSync = this.findFunctionPatternBefore(
      "attachSwitch",
      /\bsyncRuleSwitchLabel\s*\(\s*button\s*\)/,
      /\.addEventListener\s*\(/
    );
    if (switchStartupSync) {
      this.addFinding({
        id: "SMOKE-JS:startup-switch-state-rewrite",
        severity: "P1",
        category: "smoke-js",
        file: this.smokeJsSource.relativePath,
        line: switchStartupSync.line,
        message: "Smoke prototype must not rewrite switch disabled/enabled state while binding startup handlers",
        evidence: switchStartupSync.text.trim(),
        fix: "Keep initial switch labels/classes in the smoke HTML; call state sync only from user-triggered switch changes."
      });
    }
  }

  findJsPattern(pattern) {
    for (let index = 0; index < this.smokeJsSource.lines.length; index += 1) {
      const line = this.smokeJsSource.lines[index];
      if (pattern.test(line)) return { line: index + 1, text: line };
    }
    return null;
  }

  findFunctionPattern(functionName, pattern) {
    const signature = new RegExp(`\\bfunction\\s+${UiDesignGate.escapeRegex(functionName)}\\s*\\(`);
    let inFunction = false;
    let depth = 0;
    for (let index = 0; index < this.smokeJsSource.lines.length; index += 1) {
      const line = this.smokeJsSource.lines[index];
      if (!inFunction && !signature.test(line)) continue;
      if (!inFunction) inFunction = true;
      else if (pattern.test(line)) return { line: index + 1, text: line };
      for (const char of line) {
        if (char === "{") depth += 1;
        if (char === "}") depth -= 1;
      }
      if (inFunction && depth <= 0) return null;
    }
    return null;
  }

  findFunctionPatternBefore(functionName, pattern, stopPattern) {
    const signature = new RegExp(`\\bfunction\\s+${UiDesignGate.escapeRegex(functionName)}\\s*\\(`);
    let inFunction = false;
    let depth = 0;
    for (let index = 0; index < this.smokeJsSource.lines.length; index += 1) {
      const line = this.smokeJsSource.lines[index];
      if (!inFunction && !signature.test(line)) continue;
      if (!inFunction) inFunction = true;
      else {
        if (stopPattern.test(line)) return null;
        if (pattern.test(line)) return { line: index + 1, text: line };
      }
      for (const char of line) {
        if (char === "{") depth += 1;
        if (char === "}") depth -= 1;
      }
      if (inFunction && depth <= 0) return null;
    }
    return null;
  }

  assertHtmlRegex(id, pattern, message, evidence) {
    const match = this.smokeHtmlSource.text.match(pattern);
    if (match) return;
    this.addFinding({
      id,
      severity: "P1",
      category: "smoke-html",
      file: this.smokeHtmlSource.relativePath,
      line: 1,
      message,
      evidence: `missing ${evidence}`,
      fix: "Restore the smoke HTML contract anchor or update this gate in the same smoke-truth change."
    });
  }

  assertHtmlCountAtLeast({ id, pattern, minimum }) {
    const matches = this.smokeHtmlSource.text.match(pattern) || [];
    if (matches.length >= minimum) return;
    this.addFinding({
      id,
      severity: "P1",
      category: "smoke-html",
      file: this.smokeHtmlSource.relativePath,
      line: 1,
      message: `Smoke HTML expected at least ${minimum} matches for ${pattern}`,
      evidence: `found ${matches.length}`,
      fix: "Restore the smoke UI coverage before syncing docs or implementation."
    });
  }

  checkSmokeRoleTypography() {
    for (const rule of this.roleTypographyRules()) {
      const declaration = this.findRuleDeclaration(this.smokeSource, rule.selector, rule.property);
      if (declaration && declaration.value === rule.value) continue;
      this.addFinding({
        id: `ROLE-TYPOGRAPHY:${rule.selector}:${rule.property}`,
        severity: "P1",
        category: "typography",
        file: this.smokeSource.relativePath,
        line: declaration?.line || 1,
        message: `${rule.selector} does not use the canonical ${rule.role} typography token`,
        evidence: declaration ? `${rule.property}: ${declaration.value}` : `${rule.property} declaration missing`,
        fix: `Set ${rule.selector} ${rule.property} to ${rule.value}.`
      });
    }
  }

  styleGuideTypographyRules() {
    return [
      { selector: ".setting-label", property: "font-size", value: "var(--text-label)", role: "primary label text" }
    ];
  }

  checkStyleGuideRoleTypography() {
    if (this.config.smokeOnly) return;
    for (const rule of this.styleGuideTypographyRules()) {
      const declaration = this.findRuleDeclaration(this.styleSource, rule.selector, rule.property);
      if (declaration && declaration.value === rule.value) continue;
      this.addFinding({
        id: `STYLEGUIDE-ROLE-TYPOGRAPHY:${rule.selector}:${rule.property}`,
        severity: "P1",
        category: "typography",
        file: this.styleSource.relativePath,
        line: declaration?.line || 1,
        message: `${rule.selector} does not use the canonical ${rule.role} typography token`,
        evidence: declaration ? `${rule.property}: ${declaration.value}` : `${rule.property} declaration missing`,
        fix: `Set ${rule.selector} ${rule.property} to ${rule.value}.`
      });
    }
  }

  componentLayoutRules() {
    return [
      { selector: ".scroll-list", property: "display", value: "flex", role: "content-height table" },
      { selector: ".scroll-list", property: "flex-direction", value: "column", role: "content-height table" },
      { selector: ".scroll-list", property: "flex", value: "1 1 auto", role: "content-height table" },
      { selector: ".scroll-list", property: "min-height", value: "0", role: "content-height table" },
      { selector: ".rule-tools", property: "padding", value: "var(--space-2)", role: "toolbar card" },
      { selector: ".rule-tools", property: "background", value: "var(--surface)", role: "toolbar card" },
      { selector: ".rule-tools", property: "border", value: "1px solid var(--border)", role: "toolbar card" },
      { selector: ".rule-tools", property: "border-radius", value: "var(--radius-md)", role: "toolbar card" },
      { selector: ".rule-tools", property: "box-shadow", value: "0 1px 4px var(--shadow)", role: "toolbar card" },
      { selector: ".row", property: "min-height", value: "var(--setting-row-height)", role: "shared table row" },
      { selector: ".row", property: "grid-template-columns", value: "minmax(0, 1fr) auto", role: "shared table row" },
      { selector: ".row", property: "gap", value: "var(--row-gap)", role: "shared table row" },
      { selector: ".row", property: "padding", value: "var(--row-pad-y) var(--row-pad-x)", role: "shared table row" },
      { selector: ".actions", property: "gap", value: "var(--row-action-gap)", role: "row action spacing" },
      { selector: ".rule-actions", property: "gap", value: "var(--row-action-gap)", role: "row action spacing" },
      { selector: ".setting-actions", property: "gap", value: "var(--row-action-gap)", role: "row action spacing" },
      { selector: ".container-row", property: "min-height", value: "var(--setting-row-height)", role: "container table row" },
      { selector: ".container-row", property: "grid-template-columns", value: "minmax(0, 1fr) max-content var(--check-size) max-content", role: "container table row" },
      { selector: ".rule-row", property: "min-height", value: "var(--setting-row-height)", role: "rule table row" },
      { selector: ".rule-row", property: "grid-template-columns", value: "112px minmax(0, 1fr) auto", role: "rule table row" },
      { selector: ".rule-row.rule-disabled .container-pill", property: "color", value: "var(--text-muted)", role: "disabled rule text" },
      { selector: ".rule-row.rule-disabled .rule-pattern", property: "color", value: "var(--text-muted)", role: "disabled rule text" },
      { selector: ".rules-page-field.textarea-row", property: "grid-template-columns", value: "var(--row-icon-box) minmax(0, 1fr)", role: "add rule textarea row" },
      { selector: ".rule-pattern-textarea", property: "min-height", value: "96px", role: "multi-token rule input" },
      { selector: ".setting-row", property: "min-height", value: "var(--setting-row-height)", role: "settings table row" },
      { selector: ".setting-row", property: "gap", value: "var(--row-gap)", role: "settings table row" },
      { selector: ".setting-row", property: "padding", value: "var(--row-pad-y) var(--row-pad-x)", role: "settings table row" },
      { selector: ".small-btn", property: "height", value: "var(--row-action-size)", role: "row action control" },
      { selector: ".small-btn .svg-icon", property: "width", value: "var(--row-action-icon)", role: "row action icon" },
      { selector: ".small-btn .svg-icon", property: "height", value: "var(--row-action-icon)", role: "row action icon" },
      { selector: ".switch", property: "width", value: "var(--switch-width)", role: "shared switch control" },
      { selector: ".switch", property: "height", value: "var(--switch-height)", role: "shared switch control" },
      { selector: ".setting-icon", property: "width", value: "var(--setting-icon-size)", role: "row icon box" },
      { selector: ".setting-icon", property: "height", value: "var(--setting-icon-size)", role: "row icon box" },
      { selector: ".setting-icon .svg-icon", property: "width", value: "var(--row-icon-size)", role: "row icon glyph" },
      { selector: ".setting-icon .svg-icon", property: "height", value: "var(--row-icon-size)", role: "row icon glyph" },
      { selector: ".container-icon", property: "width", value: "var(--setting-icon-size)", role: "container icon box" },
      { selector: ".container-icon", property: "height", value: "var(--setting-icon-size)", role: "container icon box" },
      { selector: ".container-icon", property: "background", value: "var(--btn)", role: "container icon color" },
      { selector: ".container-icon", property: "color", value: "var(--text-muted)", role: "container icon color" },
      { selector: ".container-icon .svg-icon", property: "width", value: "var(--row-icon-size)", role: "container icon glyph" },
      { selector: ".container-icon .svg-icon", property: "height", value: "var(--row-icon-size)", role: "container icon glyph" },
      { selector: ".rule-mini-icon", property: "background", value: "var(--btn)", role: "rule container icon color" },
      { selector: ".rule-mini-icon", property: "color", value: "var(--text-muted)", role: "rule container icon color" }
    ];
  }

  checkSmokeComponentLayout() {
    for (const rule of this.componentLayoutRules()) {
      const declaration = this.findRuleDeclaration(this.smokeSource, rule.selector, rule.property);
      if (declaration && declaration.value === rule.value) continue;
      this.addFinding({
        id: `ROLE-LAYOUT:${rule.selector}:${rule.property}`,
        severity: "P1",
        category: "layout",
        file: this.smokeSource.relativePath,
        line: declaration?.line || 1,
        message: `${rule.selector} does not use the canonical ${rule.role} layout value`,
        evidence: declaration ? `${rule.property}: ${declaration.value}` : `${rule.property} declaration missing`,
        fix: `Set ${rule.selector} ${rule.property} to ${rule.value}.`
      });
    }
  }

  findRuleDeclaration(source, selector, property) {
    const selectorPattern = UiDesignGate.escapeRegex(selector);
    const ruleMatch = source.text.match(new RegExp(`(?:^|\\n)\\s*${selectorPattern}\\s*\\{([\\s\\S]*?)\\}`, "m"));
    if (!ruleMatch) return null;
    const declarationMatch = ruleMatch[1].match(new RegExp(`${UiDesignGate.escapeRegex(property)}\\s*:\\s*([^;]+);`));
    if (!declarationMatch) return null;
    const declarationIndex = ruleMatch.index + ruleMatch[0].indexOf(declarationMatch[0]);
    const line = source.text.slice(0, declarationIndex).split(/\r?\n/).length;
    return { value: declarationMatch[1].trim(), line };
  }

  enclosingSelector(source, lineNumber) {
    for (let index = lineNumber - 2; index >= 0; index -= 1) {
      const trimmed = source.lines[index].trim();
      if (!trimmed || trimmed.startsWith("@")) continue;
      if (trimmed.endsWith("{")) return trimmed.slice(0, -1).trim();
    }
    return "";
  }

  static escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  static normalizeCssValue(value) {
    return value
      .replace(/\s*,\s*/g, ",")
      .replace(/\s+/g, " ")
      .trim();
  }

  scanSmokeTypography() {
    const source = this.smokeSource;
    const rootRegistry = this.smokeTokens;
    source.lines.forEach((line, index) => {
      const lineNumber = index + 1;
      if (rootRegistry.isInsideRoot(lineNumber)) return;
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("/*") || trimmed.startsWith("*")) return;

      this.matchTypographyLine(trimmed, lineNumber);
    });
  }

  matchTypographyLine(line, lineNumber) {
    const file = this.smokeSource.relativePath;

    if (/font-size\s*:\s*(?!var\()[^;]*\d/.test(line)) {
      this.addFinding({
        id: `TYPO-FONT-SIZE-LITERAL:${lineNumber}`,
        severity: "P1",
        category: "typography",
        file,
        line: lineNumber,
        message: "Smoke CSS uses a literal font-size outside the token layer",
        evidence: line,
        fix: "Use a canonical font-size token such as --font-size-ui, --font-size-label, --font-size-meta, or --font-size-code."
      });
    }

    const weightMatch = line.match(/font-weight\s*:\s*([^;]+)/);
    if (weightMatch && !weightMatch[1].includes("var(")) {
      const weight = weightMatch[1].trim();
      this.addFinding({
        id: `TYPO-FONT-WEIGHT-LITERAL:${lineNumber}`,
        severity: /^(750|800|900)$/.test(weight) ? "P1" : "P2",
        category: "typography",
        file,
        line: lineNumber,
        message: "Smoke CSS uses a literal font-weight outside the token layer",
        evidence: line,
        fix: "Use --font-weight-regular, --font-weight-medium, --font-weight-semibold, or --font-weight-bold."
      });
    }

    const shorthandFont = line.match(/font\s*:\s*([^;]+)/);
    if (shorthandFont && /\d/.test(shorthandFont[1]) && !shorthandFont[1].includes("var(")) {
      this.addFinding({
        id: `TYPO-FONT-SHORTHAND-LITERAL:${lineNumber}`,
        severity: "P1",
        category: "typography",
        file,
        line: lineNumber,
        message: "Smoke CSS uses a literal font shorthand outside the token layer",
        evidence: line,
        fix: "Use font-family, font-size, font-weight, and line-height tokens explicitly."
      });
    }

    const lineHeightMatch = line.match(/line-height\s*:\s*([^;]+)/);
    if (lineHeightMatch && !lineHeightMatch[1].includes("var(")) {
      this.addFinding({
        id: `TYPO-LINE-HEIGHT-LITERAL:${lineNumber}`,
        severity: "P2",
        category: "typography",
        file,
        line: lineNumber,
        message: "Smoke CSS uses a literal line-height outside the token layer",
        evidence: line,
        fix: "Use --line-height-ui or --line-height-tight."
      });
    }

    const letterSpacingMatch = line.match(/letter-spacing\s*:\s*([^;]+)/);
    if (letterSpacingMatch) {
      const value = letterSpacingMatch[1].trim();
      if (value !== "0" && value !== "var(--letter-spacing-ui)") {
        this.addFinding({
          id: `TYPO-LETTER-SPACING:${lineNumber}`,
          severity: "P1",
          category: "typography",
          file,
          line: lineNumber,
          message: "Smoke CSS uses nonzero letter-spacing",
          evidence: line,
          fix: "Use --letter-spacing-ui; popup UI text should not introduce ad hoc tracking."
        });
      }
    }
  }

  checkRuntimeUiRegressionContract() {
    if (this.config.smokeOnly) return;

    const styleSources = this.runtimeSources.filter((source) => source.relativePath.endsWith(".scss"));
    const titleRoleAllowlist = new Set([
      "src/ui/styles/_navigator.scss:.app-title",
      "src/ui/styles/_navigator.scss:.sub-title",
      "src/ui/styles/_navigator.scss:.dialog-title"
    ]);
    for (const source of styleSources) {
      source.lines.forEach((line, index) => {
        const lineNumber = index + 1;
        if (/font-size\s*:\s*var\(--text-label\)/.test(line)) {
          this.addFinding({
            id: `RUNTIME-TYPOGRAPHY:text-label:${source.relativePath}:${lineNumber}`,
            severity: "P1",
            category: "runtime-typography",
            file: source.relativePath,
            line: lineNumber,
            message: "Runtime component font-size must default to the 15px normal UI token",
            evidence: line.trim(),
            fix: "Use var(--text-small) for ordinary controls, lists, dialog actions, and row text; reserve larger tokens for explicit titles only."
          });
        }
        if (/font-size\s*:\s*var\(--text-title\)/.test(line)) {
          const selector = this.enclosingSelector(source, lineNumber);
          const key = `${source.relativePath}:${selector}`;
          if (titleRoleAllowlist.has(key)) return;
          this.addFinding({
            id: `RUNTIME-TYPOGRAPHY:text-title:${source.relativePath}:${lineNumber}`,
            severity: "P1",
            category: "runtime-typography",
            file: source.relativePath,
            line: lineNumber,
            message: "Runtime 17px title token is reserved for top-level labels only",
            evidence: selector ? `${selector} { ${line.trim()} }` : line.trim(),
            fix: "Use var(--text-small) for row/internal labels or add an explicit top-level-title allowlist entry with evidence."
          });
        }
      });
    }

    const settings = this.runtimeSource("src/ui/styles/_settings.scss");
    if (settings) {
      this.assertSourceIncludes(settings, {
        id: "RUNTIME-TYPOGRAPHY:settings-row-title-ui",
        needle: ".settings-scroll .title {\n  font-weight: 750;\n  font-size: var(--text-small);",
        message: "Settings row titles must use the 15px normal UI text role",
        fix: "Use var(--text-small) for settings row titles; reserve var(--text-title) for page/header labels."
      });
      this.assertSourceIncludes(settings, {
        id: "RUNTIME-TYPOGRAPHY:settings-sub-meta",
        needle: ".settings-scroll .sub {\n  margin-top: 3px;\n  color: var(--text-muted);\n  font-size: var(--text-meta);",
        message: "Settings descriptions must use the 13px meta text role",
        fix: "Use var(--text-meta) for settings row descriptions."
      });
      this.assertSourceIncludes(settings, {
        id: "RUNTIME-SETTINGS:fixed-control-column",
        needle: "grid-template-columns: $row-icon-box minmax(0, 1fr) 156px;",
        message: "Settings rows must use a fixed right-side control column",
        fix: "Keep the settings control column fixed at 156px; do not use auto or max-content sizing."
      });
      this.assertSourceIncludes(settings, {
        id: "RUNTIME-SETTINGS:actions-right-align",
        needle: "justify-content: flex-end;",
        message: "Settings action buttons must align inside the fixed control column",
        fix: "Keep .setting-actions right-aligned inside the 156px control column."
      });
      this.assertSourceIncludes(settings, {
        id: "RUNTIME-SETTINGS:actions-fill-column",
        needle: "width: 100%;",
        message: "Settings action groups must fill the fixed control column",
        fix: "Keep .setting-actions at width: 100% so action buttons align consistently."
      });
    }

    const navigator = this.runtimeSource("src/ui/styles/_navigator.scss");
    if (navigator) {
      this.assertSourceIncludes(navigator, {
        id: "RUNTIME-TYPOGRAPHY:sub-description-meta",
        needle: ".sub-description {\n  margin-top: 2px;\n  color: var(--text-muted);\n  font-size: var(--text-meta);",
        message: "Subpage descriptions must use the 13px meta text role",
        fix: "Use var(--text-meta) for subpage descriptions."
      });
    }

    const containerStyles = this.runtimeSource("src/ui/styles/_containers.scss");
    if (containerStyles) {
      this.assertSourceIncludes(containerStyles, {
        id: "RUNTIME-TYPOGRAPHY:container-meta",
        needle: ".container-meta {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  min-width: max-content;\n  margin-top: 0;\n  font-size: var(--text-meta);",
        message: "Container row metadata must use the 13px meta text role",
        fix: "Use var(--text-meta) for container row metadata."
      });
    }

    const containers = this.runtimeSource("src/ui/ContainersSection.js");
    if (containers) {
      this.assertSourceIncludes(containers, {
        id: "RUNTIME-CONTAINER-EDIT:subpage-builder",
        needle: "buildEditPage()",
        message: "Container edit must remain a subpage flow",
        fix: "Keep container edit as #edit-container-page; do not reintroduce a modal edit flow."
      });
      this.assertSourceExcludes(containers, {
        id: "RUNTIME-CONTAINER-EDIT:no-modal-builder",
        pattern: /\bbuildEditDialog\s*\(/,
        message: "Container edit must not be implemented as a modal dialog",
        fix: "Use buildEditPage() and mode='edit' instead of buildEditDialog()."
      });
      this.assertSourceExcludes(containers, {
        id: "RUNTIME-CONTAINER-EDIT:no-edit-modal-class",
        pattern: /\bcontainer-edit-modal\b/,
        message: "Runtime container edit must not use the modal class",
        fix: "Use the containers-edit-page subpage surface."
      });
    }
  }

  checkRuntimeRowPrimitiveOwnership() {
    if (this.config.smokeOnly) return;

    const rows = this.runtimeSource("src/ui/styles/_rows.scss");
    if (!rows) {
      this.addFinding({
        id: "RUNTIME-ROW-PRIMITIVE:missing-owner",
        severity: "P1",
        category: "runtime-style-owner",
        file: this.config.runtimeStyleDir,
        line: 1,
        message: "Runtime row primitives must have one shared style owner",
        evidence: "missing src/ui/styles/_rows.scss",
        fix: "Create _rows.scss and keep row identity, row icon, and row action primitive styles there."
      });
      return;
    }

    [
      ".container-identity,\n.rule-container-badge",
      ".container-name,\n.container-pill-label",
      ".container-icon,\n.rule-mini-icon,\n.setting-icon",
      ".container-icon-btn,\n.small-btn"
    ].forEach((needle) => {
      this.assertSourceIncludes(rows, {
        id: `RUNTIME-ROW-PRIMITIVE:owner:${needle.replace(/\W+/g, "-")}`,
        needle,
        message: "Runtime row primitive selectors must be grouped in the shared row owner",
        fix: "Move row primitive base styles into src/ui/styles/_rows.scss; section files may only add layout or state modifiers."
      });
    });

    const sectionSources = [
      "src/ui/styles/_rules.scss",
      "src/ui/styles/_containers.scss",
      "src/ui/styles/_settings.scss"
    ].map((file) => this.runtimeSource(file)).filter(Boolean);

    const primitiveSelectors = [
      ".container-identity",
      ".rule-container-badge",
      ".container-name",
      ".container-pill-label",
      ".container-icon",
      ".rule-mini-icon",
      ".setting-icon",
      ".container-icon-btn",
      ".small-btn"
    ];
    const forbiddenBaseProps = [
      "display",
      "place-items",
      "grid-template-columns",
      "width",
      "height",
      "flex",
      "border-radius",
      "background",
      "color",
      "font-size",
      "font-weight",
      "white-space",
      "overflow",
      "text-overflow",
      "letter-spacing"
    ];

    for (const source of sectionSources) {
      for (const selector of primitiveSelectors) {
        const block = this.findRuleBlock(source, selector);
        if (!block) continue;
        for (const property of forbiddenBaseProps) {
          const declaration = this.findTopLevelDeclaration(block.body, property);
          if (!declaration) continue;
          const line = source.text.slice(0, block.start).split(/\r?\n/).length + declaration.lineOffset;
          this.addFinding({
            id: `RUNTIME-ROW-PRIMITIVE:section-base:${source.relativePath}:${selector}:${property}`,
            severity: "P1",
            category: "runtime-style-owner",
            file: source.relativePath,
            line,
            message: "Section stylesheet redefines a shared row primitive base property",
            evidence: `${selector} ${property}`,
            fix: "Move shared row primitive base properties to _rows.scss; leave only section-specific modifiers here."
          });
        }
      }
    }
  }

  findRuleBlock(source, selector) {
    const match = source.text.match(new RegExp(`(?:^|\\n)${UiDesignGate.escapeRegex(selector)}\\s*\\{([\\s\\S]*?)\\n\\}`, "m"));
    if (!match) return null;
    return {
      body: match[1],
      start: match.index + match[0].indexOf(match[1])
    };
  }

  findTopLevelDeclaration(body, property) {
    const pattern = new RegExp(`^\\s*${UiDesignGate.escapeRegex(property)}\\s*:`);
    let depth = 0;
    const lines = body.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      if (depth === 0 && pattern.test(line)) {
        return { lineOffset: index };
      }
      for (const char of line) {
        if (char === "{") depth += 1;
        if (char === "}") depth = Math.max(0, depth - 1);
      }
    }
    return null;
  }

  runtimeSource(relativePath) {
    return this.runtimeSources.find((source) => source.relativePath === relativePath);
  }

  assertSourceIncludes(source, { id, needle, message, fix }) {
    if (source.text.includes(needle)) return;
    this.addFinding({
      id,
      severity: "P1",
      category: "runtime-contract",
      file: source.relativePath,
      line: 1,
      message,
      evidence: `missing ${needle}`,
      fix
    });
  }

  assertSourceExcludes(source, { id, pattern, message, fix }) {
    for (let index = 0; index < source.lines.length; index += 1) {
      const line = source.lines[index];
      if (!pattern.test(line)) continue;
      this.addFinding({
        id,
        severity: "P1",
        category: "runtime-contract",
        file: source.relativePath,
        line: index + 1,
        message,
        evidence: line.trim(),
        fix
      });
    }
  }

  addFinding(finding) {
    this.findings.push(new Finding(finding));
  }

  result() {
    const open = this.findings.filter((finding) => finding.status === "open");
    const severityCounts = open.reduce((counts, finding) => {
      counts[finding.severity] = (counts[finding.severity] || 0) + 1;
      return counts;
    }, {});

    const checkedFiles = [this.config.smokeHtml, this.config.smokeCss, this.config.smokeJs];
    if (!this.config.smokeOnly) checkedFiles.push(this.config.styleCss);
    if (!this.config.smokeOnly) {
      checkedFiles.push(...this.runtimeSources.map((source) => source.relativePath));
    }
    checkedFiles.push(...this.uiHtmlFiles().filter((file) => !checkedFiles.includes(file)));

    return {
      gate: this.config.smokeOnly ? "ui-smoke" : "ui-design",
      status: open.length === 0 ? "pass" : "fail",
      summary: {
        open: open.length,
        severityCounts,
        checkedFiles
      },
      findings: this.findings
    };
  }
}

class GateReporter {
  constructor(result, config) {
    this.result = result;
    this.config = config;
  }

  print() {
    if (this.config.format === "json") {
      console.log(JSON.stringify(this.result, null, 2));
      return;
    }

    const { summary } = this.result;
    console.log(`${this.result.gate}: ${this.result.status}`);
    console.log(`open=${summary.open} P1=${summary.severityCounts.P1 || 0} P2=${summary.severityCounts.P2 || 0}`);
    console.log(`checked=${summary.checkedFiles.join(", ")}`);

    const findings = this.result.findings.slice(0, this.config.maxFindings);
    if (findings.length) {
      console.log("");
      findings.forEach((finding) => {
        console.log(`[${finding.severity}] ${finding.id}`);
        console.log(`  ${finding.file}:${finding.line}`);
        console.log(`  ${finding.message}`);
        console.log(`  evidence: ${finding.evidence}`);
        console.log(`  fix: ${finding.fix}`);
      });
    }

    if (this.result.findings.length > findings.length) {
      console.log("");
      console.log(`... ${this.result.findings.length - findings.length} more findings omitted by --max-findings`);
    }
  }
}

function main() {
  try {
    const config = CliConfig.parse(process.argv.slice(2));
    const gate = new UiDesignGate(config);
    const result = gate.run();
    new GateReporter(result, config).print();
    if (config.failOnOpen && result.summary.open > 0) process.exit(1);
  } catch (error) {
    console.error(`UI design gate error: ${error.message}`);
    process.exit(2);
  }
}

main();
