# Security Policy

## Reporting a vulnerability

**Please do not open a public issue for security vulnerabilities.**

Report them privately via [GitHub Security Advisories](https://github.com/awesumgram/awesumgram/security/advisories/new), or email **security@awesumgram.com**.

We'll acknowledge your report as quickly as we can and keep you updated on a fix. Once a fix ships, we're happy to credit you (unless you'd prefer to stay anonymous).

## Scope

This repository is the open-source AwesumGram framework. It handles your identity keys, an admin password, and provider API tokens — please flag anything that could leak or misuse those (key handling, auth bypass, SSRF in the media/branded endpoints, injection, etc.).
