import { getBackdrop, type BackdropDef } from "./chatBackdrops";
import type { BackdropId } from "./settingsAppearance";

export function BackdropArtwork({ backdrop }: { backdrop: BackdropDef }) {
  return (
    <div className="backdrop-artwork" aria-hidden="true">
      <pre>{backdrop.art}</pre>
      <pre className="backdrop-artwork__details">{backdrop.details}</pre>
    </div>
  );
}

export function ChatBackdrop({ backdropId }: { backdropId: BackdropId }) {
  return (
    <div className="chat-backdrop" data-backdrop={backdropId} aria-hidden="true">
      <BackdropArtwork backdrop={getBackdrop(backdropId)} />
    </div>
  );
}
