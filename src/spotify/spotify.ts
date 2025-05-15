// spotify.ts
import axios from "axios";
import * as dotenv from "dotenv";
dotenv.config();

const getSpotifyToken = async (): Promise<string> => {
  const clientId = "94d8b2b698144c0b9142123d49fdb451"; //process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = "ef6c175b42dc40aaaf07a8e95f959821"; //process.env.SPOTIFY_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error("Missing Spotify client credentials");
  }

  const res = await axios.post(
    "https://accounts.spotify.com/api/token",
    new URLSearchParams({ grant_type: "client_credentials" }),
    {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization:
          "Basic " +
          Buffer.from(`${clientId}:${clientSecret}`).toString("base64"),
      },
    }
  );

  return res.data.access_token;
};

export const getTrackInfo = async (
  trackId: string
): Promise<{ name: string; artist: string; album: string }> => {
  const token = await getSpotifyToken();

  const res = await axios.get(`https://api.spotify.com/v1/tracks/${trackId}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  const info = res.data;
  return {
    name: info.name,
    artist: info.artists.map((a: any) => a.name).join(", "),
    album: info.album.name,
  };
};

// 사용 예시
(async () => {
  const trackId = "3n3Ppam7vgaVa1iaRUc9Lp"; // 예: Eminem - Lose Yourself
  const track = await getTrackInfo(trackId);
  console.log("🎵 Track Info:", track);
})();
