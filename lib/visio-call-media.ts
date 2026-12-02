export type LinkQuality = "good" | "fair" | "poor";
export type MediaSample = { quality: LinkQuality; packetLoss: number | null; jitterMs: number | null; rttMs: number | null; outgoingKbps: number | null; relay: boolean | null };
type PacketCounter = { received: number; lost: number };

export function readMediaSample(report: RTCStatsReport, previous: Map<string, PacketCounter>): MediaSample {
  let received = 0;
  let lost = 0;
  let jitterMs: number | null = null;
  let pairId: string | undefined;
  let fallbackPairId: string | undefined;
  const current = new Map<string, PacketCounter>();
  report.forEach(stat => {
    if (stat.type === "transport" && stat.selectedCandidatePairId) pairId = stat.selectedCandidatePairId;
    if (stat.type === "candidate-pair" && stat.nominated && stat.state === "succeeded") fallbackPairId = stat.id;
    if (stat.type !== "inbound-rtp") return;
    const kind = stat.kind ?? stat.mediaType;
    if (kind !== "audio" && kind !== "video") return;
    if (kind === "audio" && Number.isFinite(stat.jitter)) jitterMs = Math.max(jitterMs ?? 0, stat.jitter * 1000);
    if (!Number.isFinite(stat.packetsReceived) || !Number.isFinite(stat.packetsLost)) return;
    current.set(stat.id, { received: stat.packetsReceived, lost: stat.packetsLost });
    const last = previous.get(stat.id);
    if (!last || stat.packetsReceived < last.received) return;
    received += stat.packetsReceived - last.received;
    lost += Math.max(0, stat.packetsLost - last.lost);
  });
  previous.clear();
  current.forEach((value, id) => previous.set(id, value));
  const selected = pairId ?? fallbackPairId;
  const pair = selected ? report.get(selected) : undefined;
  const rttMs = Number.isFinite(pair?.currentRoundTripTime) ? Math.round(pair.currentRoundTripTime * 1000) : null;
  const outgoingKbps = Number.isFinite(pair?.availableOutgoingBitrate) ? Math.round(pair.availableOutgoingBitrate / 1000) : null;
  const localCandidate = pair ? report.get(pair.localCandidateId) : undefined;
  const remoteCandidate = pair ? report.get(pair.remoteCandidateId) : undefined;
  const relay = localCandidate?.candidateType === "relay" || remoteCandidate?.candidateType === "relay"
    ? true : localCandidate && remoteCandidate ? false : null;
  const packetLoss = received + lost > 0 ? lost / (received + lost) : null;
  const quality = (packetLoss ?? 0) > 0.08 || (jitterMs ?? 0) > 65 || (rttMs ?? 0) > 650 || (outgoingKbps !== null && outgoingKbps < 300)
    ? "poor" : (packetLoss ?? 0) > 0.025 || (jitterMs ?? 0) > 35 || (rttMs ?? 0) > 350 ? "fair" : "good";
  return { quality, packetLoss, jitterMs, rttMs, outgoingKbps, relay };
}

type EncodingLimit = Pick<RTCRtpEncodingParameters, "maxBitrate" | "maxFramerate" | "scaleResolutionDownBy">;

export async function adaptVideoSender(sender: RTCRtpSender, baseline: Map<RTCRtpSender, EncodingLimit[]>, profile: "camera" | "screen" | "normal") {
  if (sender.track?.kind !== "video") return false;
  const parameters = sender.getParameters();
  if (!parameters.encodings?.length) return false;
  const original = baseline.get(sender);
  if (profile === "normal" && !original) return false;
  if (!original) baseline.set(sender, parameters.encodings.map(({ maxBitrate, maxFramerate, scaleResolutionDownBy }) => ({ maxBitrate, maxFramerate, scaleResolutionDownBy })));
  parameters.encodings.forEach((encoding, index) => {
    const limits = original?.[index];
    if (profile === "normal") {
      for (const key of ["maxBitrate", "maxFramerate", "scaleResolutionDownBy"] as const) {
        if (limits?.[key] === undefined) delete encoding[key];
        else encoding[key] = limits[key];
      }
    } else {
      const bitrate = profile === "screen" ? 330_000 : 180_000;
      encoding.maxBitrate = Math.min(limits?.maxBitrate ?? bitrate, bitrate);
      encoding.maxFramerate = Math.min(limits?.maxFramerate ?? 12, profile === "screen" ? 7 : 12);
      encoding.scaleResolutionDownBy = Math.max(limits?.scaleResolutionDownBy ?? 1, profile === "screen" ? 1 : 2);
    }
  });
  await sender.setParameters(parameters);
  if (profile === "normal") baseline.delete(sender);
  return true;
}

export type CallDiagnostics = {
  durationSeconds: number;
  peers: number;
  peakParticipants: number;
  reconnects: number;
  adaptedPeers: number;
  adaptations: number;
  samples: number;
  poorSamples: number;
  maxPacketLoss: number | null;
  maxRttMs: number | null;
  maxJitterMs: number | null;
  relayPeers: number | null;
};

export function emptyDiagnostics(): CallDiagnostics {
  return { durationSeconds: 0, peers: 0, peakParticipants: 1, reconnects: 0, adaptedPeers: 0, adaptations: 0, samples: 0, poorSamples: 0, maxPacketLoss: null, maxRttMs: null, maxJitterMs: null, relayPeers: null };
}
