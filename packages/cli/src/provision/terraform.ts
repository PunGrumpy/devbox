import type { Blueprint, Provider } from "./blueprint.ts";
import { JOIN_MARK } from "./cloud-config.ts";

export const CLOUD_CONFIG_FILE = "cloud-config.yaml";

/** The variable Terraform takes the join code in, which it reads from `TF_VAR_join_code`. */
export const JOIN_VARIABLE = "join_code";

interface Made {
  readonly source: { readonly source: string; readonly version: string };
  readonly local: string;
  readonly type: string;
  readonly address: string;
  readonly of: Readonly<
    Record<
      string,
      string | readonly string[] | { readonly name: string } | undefined
    >
  >;
}

const madeOf: (provider: Provider) => Made = (provider) => {
  switch (provider.kind) {
    case "hetzner": {
      return {
        source: { source: "hetznercloud/hcloud", version: "~> 1.72" },
        local: "hcloud",
        type: "hcloud_server",
        address: "ipv4_address",
        of: {
          server_type: provider.type,
          location: provider.location,
          image: provider.image,
        },
      };
    }

    case "digitalocean": {
      return {
        source: { source: "digitalocean/digitalocean", version: "~> 2.115" },
        local: "digitalocean",
        type: "digitalocean_droplet",
        address: "ipv4_address",
        of: {
          size: provider.size,
          region: provider.region,
          image: provider.image,
        },
      };
    }

    case "openstack": {
      return {
        source: {
          source: "terraform-provider-openstack/openstack",
          version: "~> 3.6",
        },
        local: "openstack",
        type: "openstack_compute_instance_v2",
        address: "access_ip_v4",
        of: {
          flavor_name: provider.flavor,
          image_name: provider.image,
          network: { name: provider.network },
          security_groups: provider.securityGroups,
        },
      };
    }

    default: {
      return provider satisfies never;
    }
  }
};

/** The address Terraform knows the machine by. */
export const resourceOf = (provider: Provider) =>
  `${madeOf(provider).type}.machine`;

/**
 * The Terraform module that makes the machine, as `main.tf.json`.
 *
 * Every provider replaces a machine whose user data changed, and a new join code changes it. So the
 * module ignores that change, and `keep` has Terraform refuse any other plan that would destroy the
 * machine and its disk.
 */
export const terraformOf = (
  { name, provider }: Blueprint,
  { keep }: { readonly keep: boolean }
) => {
  const { address, local, of, source, type } = madeOf(provider);

  const written = {
    terraform: {
      required_version: ">= 1.6",
      required_providers: { [local]: source },
    },
    variable: {
      [JOIN_VARIABLE]: {
        type: "string",
        sensitive: true,
        default: "",
        description: "The one-time code the machine joins its hub with",
      },
    },
    resource: {
      [type]: {
        machine: {
          name,
          ...of,
          user_data: `\${replace(file("\${path.module}/${CLOUD_CONFIG_FILE}"), "${JOIN_MARK}", var.${JOIN_VARIABLE})}`,
          lifecycle: { ignore_changes: ["user_data"], prevent_destroy: keep },
        },
      },
    },
    output: { address: { value: `\${${type}.machine.${address}}` } },
  };

  return `${JSON.stringify(written, null, 2)}\n`;
};
