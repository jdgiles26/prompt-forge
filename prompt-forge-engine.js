(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./engine/pf-analyzer.js'),
      require('./engine/pf-linter.js'),
      require('./engine/pf-modules.js'),
      require('./engine/pf-compiler.js'),
      require('./engine/pf-exporters.js'),
      require('./engine/pf-diff.js'),
      require('./engine/pf-polish.js')
    );
  } else {
    root.PromptForgeEngine = factory(
      root.PFAnalyzer,
      root.PFLinter,
      root.PFModules,
      root.PFCompiler,
      root.PFExporters,
      root.PFDiff,
      root.PFPolish
    );
  }
}(typeof self !== 'undefined' ? self : this, function (analyzer, linter, modules, compiler, exporters, diff, polish) {
  'use strict';
  return Object.assign({ version: '3.0.0-architect' }, analyzer, linter, modules, compiler, exporters, diff, polish);
}));
