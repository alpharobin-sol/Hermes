import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

// The type scale's steps (app/globals.css). Without them tailwind-merge reads text-small as a colour, so a size passed
// in className would not replace a component's own size.
const TYPE_STEPS = ['micro', 'small', 'body', 'lead', 'title', 'heading', 'display-sm', 'display', 'display-lg', 'hero']

const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: TYPE_STEPS }],
      tracking: [{ tracking: ['caps', 'roman'] }],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
