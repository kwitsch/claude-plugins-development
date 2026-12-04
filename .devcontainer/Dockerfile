FROM mcr.microsoft.com/devcontainers/base:ubuntu

# Keep in step with the dprint CLI the repository is formatted with (dprint.json plugins need >= 0.50).
ARG DPRINT_VERSION=0.64.3

RUN apt-get update \
  && apt-get install -y --no-install-recommends jq unzip git-lfs \
  && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL https://dprint.dev/install.sh | DPRINT_INSTALL=/usr/local sh -s "${DPRINT_VERSION}"
