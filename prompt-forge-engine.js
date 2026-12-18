(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./engine/pf-analyzer.js'),
      require('./engine/pf-linter.js'),
      require('./engine/pf-modules.js'),
      require('./engine/pf-diff.js'),
      require('./engine/pf-exporters.js'),
      require('./engine/pf-compiler.js'),
      require('./engine/pf-polish.js')
    );
  } else {
    root.PromptForgeEngine = factory(
      root.PFAnalyzer,
      root.PFLinter,
      root.PFModules,
      root.PFDiff,
      root.PFExporters,
      root.PFCompiler,
      root.PFPolish
    );
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (
  PFAnalyzer, PFLinter, PFModules, PFDiff, PFExporters, PFCompiler, PFPolish
) {
  'use strict';
  return {
    version: '3.0.0',
    analyzeTask: PFAnalyzer.analyzeTask,
    stripFillSlots: PFAnalyzer.stripFillSlots,
    lintSpec: PFLinter.lintSpec,
    applyPatch: PFLinter.applyPatch,
    buildDecisionGateSpec: PFModules.buildDecisionGateSpec,
    buildAntiEchoContract: PFModules.buildAntiEchoContract,
    buildVisualVerificationPack: PFModules.buildVisualVerificationPack,
    buildExecutableModules: PFModules.buildExecutableModules,
    diffLines: PFDiff.diffLines,
    validatePolish: PFDiff.validatePolish,
    exporters: PFExporters,
    PROFILES: PFCompiler.PROFILES,
    DEFAULT_GUARDRAILS: PFCompiler.DEFAULT_GUARDRAILS,
    estimateTokens: PFCompiler.estimateTokens,
    fnv1aHex8: PFCompiler.fnv1aHex8,
    buildStaticPrefix: PFCompiler.buildStaticPrefix,
    compilePrompt: PFCompiler.compilePrompt,
    createPolishController: PFPolish.createPolishController,
  };
});
