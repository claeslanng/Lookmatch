import { pickFiles } from '../../io/pick';
import { addPhotos, setReference } from '../../state/actions';

export async function chooseReference() {
  const [f] = await pickFiles(false);
  if (f) await setReference(f, f.name);
}

export async function choosePhotos() {
  const files = await pickFiles(true);
  if (files.length) await addPhotos(files);
}
