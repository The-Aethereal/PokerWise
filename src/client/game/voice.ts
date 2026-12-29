/**
 * Voice chat between browsers. The table only passes on the messages that set a connection up; the
 * sound itself goes directly from device to device and is never recorded or sent through the server.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { VoiceMessage, VoiceSignal } from "../../shared/games";
import { loadVoice } from "../api";
import type { GameControl } from "./useGame";

export type VoiceState = "off" | "starting" | "on" | "no_microphone" | "failed";

interface Peer {
  connection: RTCPeerConnection;
  audio: HTMLAudioElement;
  /** Candidates that came before the description they belong to. */
  early: RTCIceCandidateInit[];
  /** Which of their connections this one leads to. Unknown until the table has listed them. */
  since: number | undefined;
}

const tidy = ({ candidate, sdpMid, sdpMLineIndex, usernameFragment }: RTCIceCandidate) => ({ candidate, sdpMid, sdpMLineIndex, usernameFragment });

export interface Voice {
  state: VoiceState;
  muted: boolean;
  /** People this device cannot reach directly. */
  unreachable: string[];
  join: () => void;
  leave: () => void;
  toggleMute: () => void;
}

/** `allowed` is false once the game or this player's seat is gone. The microphone is then released at once. */
export function useVoice(control: GameControl | null, me: string, allowed: boolean): Voice {
  const [state, setState] = useState<VoiceState>("off");
  const [muted, setMuted] = useState(true);
  const [unreachable, setUnreachable] = useState<string[]>([]);
  const peers = useRef(new Map<string, Peer>());
  const stream = useRef<MediaStream | null>(null);
  const servers = useRef<RTCIceServer[]>([]);
  /** People who were tried twice already, until it works. */
  const retried = useRef(new Set<string>());
  /** Goes up whenever voice stops, so a microphone that is granted too late is given back. */
  const attempt = useRef(0);
  const say = control?.say;
  const members = control?.voice.members ?? [];
  const signals = control?.voice.signals;
  const live = control?.live ?? false;

  const send = useCallback((message: VoiceMessage) => say?.(message), [say]);

  const drop = useCallback((id: string) => {
    const peer = peers.current.get(id);
    if (!peer) return;
    peer.connection.close();
    peer.audio.srcObject = null;
    peers.current.delete(id);
    setUnreachable((old) => old.filter((x) => x !== id));
  }, []);

  const open = useCallback(
    (id: string): Peer => {
      const connection = new RTCPeerConnection({ iceServers: servers.current });
      const audio = new Audio();
      audio.autoplay = true;
      const peer: Peer = { connection, audio, early: [], since: undefined };
      peers.current.set(id, peer);
      for (const track of stream.current?.getTracks() ?? []) connection.addTrack(track, stream.current!);
      connection.ontrack = ({ streams }) => {
        audio.srcObject = streams[0] ?? null;
        void audio.play().catch(() => {}); // joining was a tap, so browsers allow this
      };
      connection.onicecandidate = ({ candidate }) => candidate && send({ type: "voiceSignal", to: id, signal: { candidate: tidy(candidate) } });
      connection.onconnectionstatechange = () => {
        const now = connection.connectionState;
        if (now === "connected") {
          retried.current.delete(id);
          setUnreachable((old) => old.filter((x) => x !== id));
        }
        if (now !== "failed" || peers.current.get(id) !== peer) return;
        if (!retried.current.has(id) && me < id) {
          retried.current.add(id);
          drop(id);
          const fresh = open(id);
          fresh.since = peer.since;
          void offer(id, fresh);
        } else setUnreachable((old) => (old.includes(id) ? old : [...old, id]));
      };
      return peer;
    },
    [me, send, drop],
  );

  const offer = async (id: string, peer: Peer) => {
    await peer.connection.setLocalDescription(await peer.connection.createOffer());
    send({ type: "voiceSignal", to: id, signal: { description: peer.connection.localDescription!.toJSON() as VoiceSignal["description"] } });
  };

  // One side of every pair starts, so two offers never cross.
  const ids = members.map((m) => `${m.since} ${m.id}`).join();
  useEffect(() => {
    if (state !== "on") return;
    const here = new Map(ids.split(",").filter(Boolean).map((m) => [m.slice(m.indexOf(" ") + 1), Number(m.slice(0, m.indexOf(" ")))]));
    for (const [id, peer] of peers.current) {
      if (!here.has(id) || (peer.since !== undefined && peer.since !== here.get(id))) drop(id);
      else peer.since = here.get(id);
    }
    if (!here.has(me)) return;
    for (const [id, since] of here) {
      if (id === me || peers.current.has(id) || me > id) continue;
      const peer = open(id);
      peer.since = since;
      void offer(id, peer);
    }
  }, [ids, state, me, open, drop]);

  useEffect(() => {
    if (state !== "on" || !signals) return;
    return signals((from, { description, candidate }) => {
      void (async () => {
        let peer = peers.current.get(from);
        if (description) {
          if (description.type === "offer") {
            // An offer always starts afresh. The old connection, if any, is dead on their side.
            drop(from);
            peer = open(from);
          }
          if (!peer) return;
          await peer.connection.setRemoteDescription(description);
          for (const c of peer.early.splice(0)) await peer.connection.addIceCandidate(c);
          if (description.type === "offer") {
            await peer.connection.setLocalDescription(await peer.connection.createAnswer());
            send({ type: "voiceSignal", to: from, signal: { description: peer.connection.localDescription!.toJSON() as VoiceSignal["description"] } });
          }
        } else if (candidate && peer) {
          if (peer.connection.remoteDescription) await peer.connection.addIceCandidate(candidate);
          else peer.early.push(candidate);
        }
      })().catch(() => {
        // A message from a connection that has been replaced meanwhile.
      });
    });
  }, [state, signals, open, drop, send]);

  // After a break, the table has forgotten who was talking.
  const said = useRef(false);
  useEffect(() => {
    if (state !== "on") return;
    if (!live) for (const id of [...peers.current.keys()]) drop(id);
    if (live && !said.current) send({ type: "voice", on: true, muted });
    said.current = live;
  }, [live, state, send, drop]);

  const stop = useCallback(() => {
    attempt.current++;
    retried.current.clear();
    for (const id of [...peers.current.keys()]) drop(id);
    for (const track of stream.current?.getTracks() ?? []) track.stop();
    stream.current = null;
    said.current = false;
  }, [drop]);
  useEffect(() => stop, [stop]);
  const reset = useCallback(() => {
    stop();
    setState("off");
    setMuted(true);
    setUnreachable([]);
  }, [stop]);
  useEffect(() => {
    if (!allowed) reset();
  }, [allowed, reset]);

  const join = async () => {
    if (state === "starting" || state === "on") return;
    setState("starting");
    const mine = attempt.current;
    let given: MediaStream;
    try {
      servers.current = await loadVoice();
      given = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (error) {
      if (mine !== attempt.current) return;
      stop();
      return setState(error instanceof DOMException || error instanceof TypeError ? "no_microphone" : "failed");
    }
    if (mine !== attempt.current) return given.getTracks().forEach((track) => track.stop()); // they have left meanwhile
    stream.current = given;
    for (const track of given.getTracks()) track.enabled = false; // nobody is heard before they choose to be
    setMuted(true);
    said.current = true;
    send({ type: "voice", on: true, muted: true });
    setState("on");
  };

  return {
    state,
    muted,
    unreachable,
    join: () => void join(),
    leave: () => {
      send({ type: "voice", on: false, muted: true });
      reset();
    },
    toggleMute: () => {
      const next = !muted;
      for (const track of stream.current?.getTracks() ?? []) track.enabled = !next;
      setMuted(next);
      send({ type: "voice", on: true, muted: next });
    },
  };
}

