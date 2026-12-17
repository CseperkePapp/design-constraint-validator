# Releasing Design Constraint Validator

Use a version tag on a verified commit. GitHub Actions publishes the npm package
with provenance. Once npm confirms the exact version, the same workflow submits
stable releases to the official MCP Registry and checks the published manifest.
Never run a manual npm publish.

## Prepare a release

Use Node 24 for development and publishing. Start from a clean branch based on
the latest main. A patch covers fixes, a minor release adds compatible features
and a major release changes the public contract.

1. Update the changelog and run `npm ci --ignore-scripts`.
2. Run `npm version patch --no-git-tag-version` for a patch. The npm version
   hook synchronizes both version fields in `server.json`. Check the package,
   lockfile and manifest together. If the intended version is already present,
   skip the bump.
3. Run `npm run check`, `npm audit --omit=dev`, `npm audit` and
   `npm run check:pack`. The last command requires registry access and checks
   the built tarball in a temporary consumer project, including the CLI version,
   MCP handshake, six tools and order file errors. Review any audit findings.
4. Inspect `npm pack --dry-run --json`. Commit the changelog, package, lockfile
   and manifest together. Keep generated build files out of the commit.
5. Merge the reviewed release branch only after CI passes. Confirm the exact
   commit, package version, release notes, npm authorization and maintainer
   approval before tagging.

## Publish and verify

For a release already prepared on main, replace `X.Y.Z` with that exact
version. Create the tag at the approved commit and push only that tag.

```sh
git tag vX.Y.Z <approved-commit>
git push origin refs/tags/vX.Y.Z
```

Creating the same tag on the approved commit through GitHub Releases also
triggers the workflow. A release page is optional. The SBOM workflow attaches
JSON and XML inventories to a published GitHub Release. If an inventory is
missing, run **Generate SBOM** from `main` and enter the existing release tag
in `release_tag`. It reads the tagged source and attaches only missing files.
Leaving the tag blank generates workflow artifacts only.

- Watch [Publish to npm](https://github.com/CseperkePapp/design-constraint-validator/actions/workflows/publish.yml).
  The job runs the production audit, checks the build and tag, publishes and
  polls npm. Confirm the exact version with `npm view design-constraint-validator@X.Y.Z version`.
- Stable tag runs then use GitHub OIDC and a checksum-pinned MCP publisher
  to submit `server.json`. Verify the identifier, version and stdio transport
  in the [MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=design-constraint-validator).
- The package contains the CLI, core, adapters, themes, MCP server, manifest,
  README and license. Use `npx -y --package design-constraint-validator dcv-mcp`
  to launch the MCP server.

## Authentication and recovery

The npm job authenticates only with [trusted publishing](https://docs.npmjs.com/trusted-publishers/).
No long-lived npm token is stored in the repository. On npmjs.com, the package's
**Settings → Trusted Publisher** must name GitHub Actions, the repository
`CseperkePapp/design-constraint-validator` and the workflow file `publish.yml`.
The job needs `id-token: write` and npm 11.5.1 or later, which Node 24 provides.
Never commit a token or print it in logs. The MCP job authenticates independently
with the identity of the tagged GitHub workflow.

If npm answers `E404 Not Found` on `PUT`, it rejected the publish credential:
check the trusted publisher settings before anything else. Tags created before
this change still pass the old `NPM_TOKEN` secret. Before rerunning a failed job
on such a tag, configure the trusted publisher and delete the `NPM_TOKEN` secret,
so the job can only authenticate with its OIDC identity.

If npm fails, check whether the exact version already exists before retrying.
If it is absent, correct the authorization or other failure and rerun the
failed job on the original tag. If only MCP failed, rerun failed jobs so npm
is left alone. An existing MCP entry is verified without resubmitting it.
Never overwrite a published version or move a published tag.
