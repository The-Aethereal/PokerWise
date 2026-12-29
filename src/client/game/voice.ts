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
  retried: boolean;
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

export function useVoice(control: GameControl | null, me: string): Voice {
  const [state, setState] = useState<VoiceState>("off");
  const [muted, setMuted] = useState(true);
  const [unreachable, setUnreachable] = useState<string[]>([]);
  const peers = useRef(new Map<string, Peer>());
  const stream = useRef<MediaStream | null>(null);
  const servers = useRef<RTCIceServer[]>([]);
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
      const peer: Peer = { connection, audio, early: [], retried: false };
      peers.current.set(id, peer);
      for (const track of stream.current?.getTracks() ?? []) connection.addTrack(track, stream.current!);
      connection.ontrack = ({ streams }) => {
        audio.srcObject = streams[0] ?? null;
        void audio.play().catch(() => {}); // joining was a tap, so browsers allow this
      };
      connection.onicecandidate = ({ candidate }) => candidate && send({ type: "voiceSignal", to: id, signal: { candidate: tidy(candidate) } });
      connection.onconnectionstatechange = () => {
        const now = connection.connectionState;
        if (now === "connected") setUnreachable((old) => old.filter((x) => x !== id));
        if (now !== "failed") return;
        if (!peer.retried && me < id) {
          peer.retried = true;
          void offer(id, peer, true);
        } else setUnreachable((old) => (old.includes(id) ? old : [...old, id]));
      };
      return peer;
    },
    [me, send],
  );

  const offer = async (id: string, peer: Peer, restart = false) => {
    await peer.connection.setLocalDescription(await peer.connection.createOffer({ iceRestart: restart }));
    send({ type: "voiceSignal", to: id, signal: { description: peer.connection.localDescription!.toJSON() as VoiceSignal["description"] } });
  };

  // One side of every pair starts, so two offers never cross.
  const ids = members.map((m) => m.id).join();
  useEffect(() => {
    if (state !== "on") return;
    const here = new Set(ids.split(","));
    for (const id of peers.current.keys()) if (!here.has(id)) drop(id);
    if (!here.has(me)) return;
    for (const id of here) if (id !== me && !peers.current.has(id) && me < id) void offer(id, open(id));
  }, [ids, state, me, open, drop]);

  useEffect(() => {
    if (state !== "on" || !signals) return;
    return signals((from, { description, candidate }) => {
      void (async () => {
        let peer = peers.current.get(from);
        if (description) {
          if (description.type === "offer" && (!peer || peer.connection.signalingState === "closed")) peer = open(from);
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
  }, [state, signals, open, send]);

  // After a break, the table has forgotten who was talking.
  const said = useRef(false);
  useEffect(() => {
    if (state !== "on") return;
    if (live && !said.current) send({ type: "voice", on: true, muted });
    said.current = live;
  }, [live, state, send]);

  const stop = useCallback(() => {
    for (const id of [...peers.current.keys()]) drop(id);
    for (const track of stream.current?.getTracks() ?? []) track.stop();
    stream.current = null;
    said.current = false;
  }, [drop]);
  useEffect(() => stop, [stop]);

  const join = async () => {
    if (state === "starting" || state === "on") return;
    setState("starting");
    try {
      servers.current = await loadVoice();
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (error) {
      stop();
      return setState(error instanceof DOMException || error instanceof TypeError ? "no_microphone" : "failed");
    }
    for (const track of stream.current.getTracks()) track.enabled = false; // nobody is heard before they choose to be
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
      stop();
      setState("off");
      setUnreachable([]);
    },
    toggleMute: () => {
      const next = !muted;
      for (const track of stream.current?.getTracks() ?? []) track.enabled = !next;
      setMuted(next);
      send({ type: "voice", on: true, muted: next });
    },
  };
}

