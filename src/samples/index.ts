import grimmart from "./grimmart-checkout.html?raw";
import moonlit from "./moonlit-signup.html?raw";
import lantern from "./lantern-books.html?raw";

export interface Sample {
  id: "grimmart-checkout" | "moonlit-signup" | "lantern-books";
  name: string;
  description: string;
  html: string;
}

export const SAMPLES: readonly Sample[] = [
  {
    id: "grimmart-checkout",
    name: "Grimmart Checkout",
    description:
      "A fictional checkout page with a missing image description, an unlabeled field, faint text, an unnamed button, and wording that may pressure shoppers.",
    html: grimmart,
  },
  {
    id: "moonlit-signup",
    name: "Moonlit Signup",
    description:
      "A fictional sign-up form with missing labels, faint text, an image without alt text, an unnamed icon button, and a positive tabindex.",
    html: moonlit,
  },
  {
    id: "lantern-books",
    name: "Lantern Books",
    description:
      "A fictional bookshop page built with landmarks, headings, labeled controls, and strong contrast, as a comparison page for the other two.",
    html: lantern,
  },
];

export const DEFAULT_SAMPLE_ID = "grimmart-checkout";

export function getSample(id: Sample["id"]): Sample {
  const sample = SAMPLES.find((candidate) => candidate.id === id);
  if (sample === undefined) {
    throw new Error(`Unknown sample: ${id}`);
  }
  return sample;
}
