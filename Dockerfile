# Blood toolchain for AI_ANT: pinned release archive + clang and wasm-ld.
# Build is done by ./dev; no sudo or host packages needed, only docker.
FROM ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09

ARG BLOOD_VERSION=0.0.25
ARG BLOOD_SHA256=0c5e90877eda2a174500dbe02f37b35b0c5e771a7e60919b3eb42cb517fd7e84

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl clang lld \
 && rm -rf /var/lib/apt/lists/*

# `blood` and `std-store` must stay side by side.
RUN curl -fsSL -o /tmp/blood.tgz \
      "https://github.com/anomalyco/blood/releases/download/v${BLOOD_VERSION}/blood-${BLOOD_VERSION}-linux-x86_64.tar.gz" \
 && echo "${BLOOD_SHA256}  /tmp/blood.tgz" | sha256sum -c - \
 && mkdir -p /opt/blood \
 && tar xzf /tmp/blood.tgz -C /opt/blood \
 && rm /tmp/blood.tgz

ENV PATH=/opt/blood:$PATH \
    HOME=/tmp
WORKDIR /work
