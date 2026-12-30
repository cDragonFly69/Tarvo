import { z } from 'zod'

/** Saved accounts may still carry a proxy binding from the removed Shield feature. */
export function validShieldBinding(value: unknown): boolean {
  return z
    .strictObject({
      proxyNodeId: z
        .string()
        .regex(/^[\w.-]{1,128}$/)
        .optional(),
      lastExit: z
        .strictObject({
          ip: z.union([z.ipv4(), z.ipv6()]),
          country: z.string().regex(/^[A-Z]{2}$/),
          asn: z.string().regex(/^AS\d+$/),
          org: z.string()
        })
        .optional()
    })
    .optional()
    .safeParse(value).success
}
