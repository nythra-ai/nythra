# Shield test files

- `vulnerable-package-lock.json`: a lockfile pinning lodash 4.17.15 and minimist 1.2.0, old versions
  with real published advisories (OSV.dev), and `lodahs`, a look-alike of lodash.
- `vulnerable-workflow.yml`: a GitHub Actions workflow with deliberate mistakes. Do not use it.
