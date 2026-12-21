import { foldName, type ApprovedFighter } from "./boxing-fighters";

// Individually reviewed Commons files for approved profiles without a feed image.
// Keep source and credit together. Never create a fighter from a schedule name.
const portraits = [
  {
    name: "Erislandy Lara",
    title: "Erislandy Lara",
    file: "Erislandy_Lara.jpg",
    image: "https://upload.wikimedia.org/wikipedia/commons/e/e2/Erislandy_Lara.jpg",
    author: "Larry Burton (crop)",
    license: "CC BY-SA 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
  },
  {
    name: "Devin Haney",
    title: "Devin Haney",
    file: "Devin_Haney_in_2024.jpg",
    image:
      "https://upload.wikimedia.org/wikipedia/commons/5/5b/Devin_Haney_in_2024.jpg",
    author: "MILLION DOLLAZ WORTH OF GAME (crop)",
    license: "CC BY 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/",
  },
  {
    name: "Gervonta Davis",
    title: "Gervonta Davis",
    file: "Gervonta2018.jpg",
    image:
      "https://upload.wikimedia.org/wikipedia/commons/1/19/Gervonta2018.jpg",
    author: "SlothyHiggins",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  {
    name: "Jake Paul",
    title: "Jake Paul",
    file: "Jake_Paul_in_2021_(cropped).png",
    image:
      "https://upload.wikimedia.org/wikipedia/commons/6/6c/Jake_Paul_in_2021_(cropped).png",
    author: "MMG",
    license: "CC BY 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/",
  },
  {
    name: "Cedric Doumbe",
    title: "Cédric Doumbé",
    file: "Cedric-Doumbe-2017.jpg",
    image:
      "https://upload.wikimedia.org/wikipedia/commons/e/e1/Cedric-Doumbe-2017.jpg",
    author: "Paulblank (www.postproduktie.nl)",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  },
  {
    name: "Amanda Serrano",
    title: "Amanda Serrano",
    file: "Amanda_Serrano_(Aviator_Arena,_2011)_(cropped).jpg",
    image:
      "https://thumb.wikimedia.org/wikipedia/commons/thumb/5/50/Amanda_Serrano_(Aviator_Arena,_2011)_(cropped).jpg/330px-Amanda_Serrano_(Aviator_Arena,_2011)_(cropped).jpg",
    author: "McPhail (crop)",
    license: "CC0 1.0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
  },
];

export function withReviewedPortraits(
  approved: ReadonlyMap<string, ApprovedFighter>,
) {
  const result = new Map(approved);
  for (const p of portraits) {
    const key = foldName(p.name);
    const f = approved.get(key);
    const article = encodeURIComponent(p.title.replaceAll(" ", "_"));
    if (
      !f ||
      f.photo ||
      f.name !== p.name ||
      f.wiki_title !== p.title ||
      f.wiki_url !== "https://en.wikipedia.org/wiki/" + article
    )
      continue;
    result.set(key, {
      ...f,
      photo: {
        thumb_url: p.image,
        file_page: "https://commons.wikimedia.org/wiki/File:" + p.file,
        author: p.author,
        license: p.license,
        license_url: p.licenseUrl,
      },
    });
  }
  return result;
}
