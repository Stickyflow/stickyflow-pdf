// The SFL gallery beside this project, or the folder in SFL_GALLERY: the examples the sample PDFs are made of.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const GALLERY = resolve(process.env.SFL_GALLERY ?? resolve(import.meta.dirname, '../../SFL-Gallery'))

export function galleryPath(path: string): string {
  const file = resolve(GALLERY, path)
  if (!existsSync(file)) throw new Error(`${path} is not in the SFL gallery at ${GALLERY}; set SFL_GALLERY to its folder`)
  return file
}

export const gallery = (path: string): string => readFileSync(galleryPath(path), 'utf8')
