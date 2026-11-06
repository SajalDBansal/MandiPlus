/**
 * Connection to Munim, the voice agent (server: mandikhata/agent, LiveKit).
 *
 *  - POST /agent/token gives a room token; joining the room dispatches the agent.
 *  - Munim's voice plays through a hidden <audio> element.
 *  - Both sides' speech arrives as text on "lk.transcription" (agent text is synced to its audio).
 *  - Screen instructions arrive as JSON on the "munim.ui" topic (see AgentUiEvent).
 *  - Typed commands, confirm/cancel and the mobile-number form go to the agent by RPC "munim.action".
 *
 * Lives outside React so a conversation survives page navigation.
 */
import { Room, RoomEvent, Track, type Participant, type RemoteTrack } from "livekit-client";
import { api } from "@/lib/api";

export type AgentPhase = "initializing" | "listening" | "thinking" | "speaking";

export interface Transcript {
  id: string;
  role: "user" | "agent";
  text: string;
  final: boolean;
}

export interface MunimHandlers {
  onUiEvent: (event: Record<string, unknown>) => void;
  onTranscript: (t: Transcript) => void;
  onAgentPhase: (phase: AgentPhase) => void;
  onDisconnected: (reason: string) => void;
}

const TRANSCRIPTION_TOPIC = "lk.transcription";

let room: Room | null = null;
let connecting: Promise<void> | null = null;
let rpcMethod = "munim.action";
let agentIdentity: string | null = null;
let agentWaiters: ((id: string) => void)[] = [];
let muted = false;
const audioEls = new Set<HTMLMediaElement>();

export const isConnected = () => room?.state === "connected";

function noteAgent(p: Participant, h: MunimHandlers) {
  if (!p.isAgent) return;
  agentIdentity = p.identity;
  agentWaiters.forEach((w) => w(p.identity));
  agentWaiters = [];
  const phase = p.attributes["lk.agent.state"];
  if (phase) h.onAgentPhase(phase as AgentPhase);
}

/** Resolves with the agent's identity once it has joined (it is dispatched when we join). */
function waitForAgent(timeoutMs = 20000): Promise<string> {
  if (agentIdentity) return Promise.resolve(agentIdentity);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Munim didn't join. Is the voice agent service running?")), timeoutMs);
    agentWaiters.push((id) => {
      clearTimeout(timer);
      resolve(id);
    });
  });
}

function cleanup() {
  audioEls.forEach((el) => el.remove());
  audioEls.clear();
  agentIdentity = null;
  room = null;
}

export async function connect(h: MunimHandlers): Promise<void> {
  if (connecting) return connecting;
  if (room && room.state !== "disconnected") return;

  connecting = (async () => {
    const t = await api.agent.token();
    rpcMethod = t.rpcMethod;
    const r = new Room({ audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    room = r;

    r.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
      if (track.kind !== Track.Kind.Audio) return;
      const el = track.attach();
      el.muted = muted;
      el.style.display = "none";
      document.body.appendChild(el);
      audioEls.add(el);
    });
    r.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
      track.detach().forEach((el) => {
        el.remove();
        audioEls.delete(el);
      });
    });
    r.on(RoomEvent.ParticipantConnected, (p) => noteAgent(p, h));
    r.on(RoomEvent.ParticipantAttributesChanged, (changed, p) => {
      if (p.isAgent && changed["lk.agent.state"]) h.onAgentPhase(changed["lk.agent.state"] as AgentPhase);
    });
    r.on(RoomEvent.ParticipantDisconnected, (p) => {
      if (p.identity === agentIdentity) {
        agentIdentity = null;
        r.disconnect();
      }
    });
    r.on(RoomEvent.Disconnected, (reason) => {
      if (room === r) cleanup();
      h.onDisconnected(String(reason ?? ""));
    });

    r.registerTextStreamHandler(t.uiTopic, async (reader) => {
      try {
        h.onUiEvent(JSON.parse(await reader.readAll()));
      } catch {
        /* not JSON: ignore */
      }
    });
    r.registerTextStreamHandler(TRANSCRIPTION_TOPIC, async (reader, from) => {
      const attrs = reader.info.attributes ?? {};
      const id = attrs["lk.segment_id"] ?? reader.info.id;
      const role = from.identity === r.localParticipant.identity ? "user" : "agent";
      let text = "";
      for await (const chunk of reader) {
        text += chunk;
        h.onTranscript({ id, role, text, final: false });
      }
      // Agent text streams end when the sentence has been spoken; user streams say if they are final.
      h.onTranscript({ id, role, text, final: role === "agent" || attrs["lk.transcription_final"] === "true" });
    });

    await r.connect(t.url, t.token);
    await r.startAudio().catch(() => undefined);
    r.remoteParticipants.forEach((p) => noteAgent(p, h));
  })();

  try {
    await connecting;
  } catch (e) {
    room?.disconnect();
    cleanup();
    throw e;
  } finally {
    connecting = null;
  }
}

export async function disconnect() {
  const r = room;
  if (!r) return;
  await r.disconnect();
  cleanup();
}

/** Turn the microphone on/off (the browser asks for permission the first time). */
export async function setMic(on: boolean) {
  if (!room) throw new Error("Not connected");
  await room.localParticipant.setMicrophoneEnabled(on);
}

/** Mute Munim's voice (Settings → "Read totals aloud" off); text still shows. */
export function setMuted(m: boolean) {
  muted = m;
  audioEls.forEach((el) => (el.muted = m));
}

/** Send an action to the agent. Returns its JSON reply ({ok, said?, error?}). */
export async function action(payload: Record<string, unknown>): Promise<{ ok: boolean; said?: string; error?: string }> {
  if (!room) throw new Error("Not connected");
  const destinationIdentity = await waitForAgent();
  let res = "";
  for (let attempt = 0; ; attempt++) {
    try {
      res = await room.localParticipant.performRpc({ destinationIdentity, method: rpcMethod, payload: JSON.stringify(payload), responseTimeout: 20000 });
      break;
    } catch (e) {
      // The agent registers its method a moment after joining: retry briefly.
      if ((e as { code?: number }).code !== 1400 || attempt >= 10) throw e;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  try {
    return JSON.parse(res);
  } catch {
    return { ok: true };
  }
}
