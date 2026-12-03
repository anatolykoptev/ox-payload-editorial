# Security policy

Report a vulnerability through GitHub private vulnerability reporting:
https://github.com/anatolykoptev/ox-payload-editorial/security/advisories/new — or open the Security
tab of this repository and choose "Report a vulnerability". Do not open a
public issue for it.

Include what is affected, the input or steps that trigger the problem, the
impact you see and, if you have one, a suggested fix. You will get an
acknowledgement within a few days. Fixes ship in a patch release and are
credited unless you ask otherwise.

## Supported versions

The latest release. The package is pre-1.0, so a fix lands in the next release rather than in older ones.

## What counts

The package turns markdown into stored rich text and renders stored rich text as HTML. Reports in these areas are in
scope: markdown or directive input that makes a write store or render something it should not (script injection through
a link, label, caption or code block, for example), a way to read or write a document through the `markdown` field that
the collection's access control would refuse, and a way to make the round-trip guard return a body that does not match
what is stored. Vulnerabilities in Payload, Next.js or React themselves belong to those projects.
