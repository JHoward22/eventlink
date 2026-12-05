// @ts-nocheck -- ported prototype code; written for looser compiler settings than this project.
import fourthRopeArena from "@/assets/fourth_rope_arena_1795670559825.jpg.asset.json";
import westsideConcert from "@/assets/westside_live_concert_1795670560672.jpg.asset.json";
import vipLounge from "@/assets/covert_vip_lounge_1795670560746.jpg.asset.json";
import championshipRing from "@/assets/championship_ring_night_1795670560830.jpg.asset.json";

const fourthRopeArenaImg = fourthRopeArena.url;
const westsideConcertImg = westsideConcert.url;
const vipLoungeImg = vipLounge.url;
const championshipRingImg = championshipRing.url;

export const EVENT_IMAGES = {
  fourthRopeArena: fourthRopeArenaImg,
  westsideConcert: westsideConcertImg,
  vipLounge: vipLoungeImg,
  championshipRing: championshipRingImg,
};

export function resolveEventImage(image: string): string {
  if (!image) return fourthRopeArenaImg;
  if (image === "fourthRopeArena" || image.includes("fourth_rope_arena")) return fourthRopeArenaImg;
  if (image === "westsideConcert" || image.includes("westside_live_concert"))
    return westsideConcertImg;
  if (image === "vipLounge" || image.includes("covert_vip_lounge")) return vipLoungeImg;
  if (image === "championshipRing" || image.includes("championship_ring_night"))
    return championshipRingImg;
  return image;
}
