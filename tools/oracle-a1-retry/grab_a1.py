"""
Keeps trying to create an Oracle Cloud Always Free Ampere A1 instance until
capacity frees up, then stops, beeps and prints the server's public IP.

Setup (one time):
  1. pip install oci
  2. In Oracle Console: Profile (top right) > My profile > API keys > Add API key
     > Generate key pair > download the private key > Add. Copy the config
     preview it shows into  C:\\Users\\<you>\\.oci\\config  and set key_file=
     to where you saved the private key.
  3. Make an SSH key for logging into the server:
        ssh-keygen -t ed25519
  4. python grab_a1.py

Leave the window open. Stop with Ctrl+C.
"""

import os
import sys
import time
import datetime

try:
    import oci
except ImportError:
    sys.exit("The OCI SDK is missing. Run:  pip install oci")

# ----------------------------- settings -----------------------------------
# Sizes to ask for, taking turns one round each (OCPU, GB). Always Free allows up to
# 4 OCPU / 24 GB in total; the smaller size is often available sooner.
SIZES = [(4, 24), (2, 12)]
BOOT_VOLUME_GB = 50       # Always Free allows up to 200 GB block storage
DISPLAY_NAME = "regent-a1"
SHAPE = "VM.Standard.A1.Flex"
OS_NAME = "Canonical Ubuntu"
OS_VERSION = "22.04"
SSH_PUBLIC_KEY = os.path.expanduser("~/.ssh/id_ed25519.pub")
RETRY_SECONDS = 60        # wait between rounds (don't go much lower: 429s)
OCI_PROFILE = "DEFAULT"

# Leave blank to auto-detect / auto-create.
COMPARTMENT_ID = ""
SUBNET_ID = ""
IMAGE_ID = ""
# ---------------------------------------------------------------------------

LOG_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "grab_a1.log")


def log(msg):
    line = f"[{datetime.datetime.now():%Y-%m-%d %H:%M:%S}] {msg}"
    print(line, flush=True)
    with open(LOG_FILE, "a", encoding="utf-8") as f:
        f.write(line + "\n")


def notify(title, text):
    """Beep and show a Windows popup (best effort)."""
    try:
        import winsound
        for _ in range(5):
            winsound.Beep(1200, 300)
            time.sleep(0.15)
    except Exception:
        print("\a")
    try:
        import ctypes
        ctypes.windll.user32.MessageBoxW(0, text, title, 0x40)
    except Exception:
        pass


def find_or_create_subnet(net, compartment_id):
    for vcn in oci.pagination.list_call_get_all_results(
            net.list_vcns, compartment_id, lifecycle_state="AVAILABLE").data:
        for sn in oci.pagination.list_call_get_all_results(
                net.list_subnets, compartment_id, vcn_id=vcn.id,
                lifecycle_state="AVAILABLE").data:
            if not sn.prohibit_public_ip_on_vnic:
                log(f"Using existing public subnet '{sn.display_name}' in VCN '{vcn.display_name}'")
                return sn.id

    log("No public subnet found, creating a VCN + internet gateway + subnet ...")
    vcn = net.create_vcn(oci.core.models.CreateVcnDetails(
        compartment_id=compartment_id, cidr_blocks=["10.0.0.0/16"],
        display_name="a1-vcn", dns_label="a1vcn")).data
    oci.wait_until(net, net.get_vcn(vcn.id), "lifecycle_state", "AVAILABLE")

    igw = net.create_internet_gateway(oci.core.models.CreateInternetGatewayDetails(
        compartment_id=compartment_id, vcn_id=vcn.id, is_enabled=True,
        display_name="a1-igw")).data
    oci.wait_until(net, net.get_internet_gateway(igw.id), "lifecycle_state", "AVAILABLE")

    net.update_route_table(vcn.default_route_table_id, oci.core.models.UpdateRouteTableDetails(
        route_rules=[oci.core.models.RouteRule(
            destination="0.0.0.0/0", destination_type="CIDR_BLOCK",
            network_entity_id=igw.id)]))

    sn = net.create_subnet(oci.core.models.CreateSubnetDetails(
        compartment_id=compartment_id, vcn_id=vcn.id, cidr_block="10.0.0.0/24",
        display_name="a1-public-subnet", dns_label="pub",
        prohibit_public_ip_on_vnic=False)).data
    oci.wait_until(net, net.get_subnet(sn.id), "lifecycle_state", "AVAILABLE")
    log("Network created (default security list allows SSH on port 22).")
    return sn.id


def find_image(compute, compartment_id):
    imgs = compute.list_images(
        compartment_id, operating_system=OS_NAME, operating_system_version=OS_VERSION,
        shape=SHAPE, sort_by="TIMECREATED", sort_order="DESC").data
    if not imgs:
        sys.exit(f"No {OS_NAME} {OS_VERSION} image found for {SHAPE}. Set IMAGE_ID manually.")
    log(f"Using image {imgs[0].display_name}")
    return imgs[0].id


def existing_instance(compute, compartment_id):
    for inst in oci.pagination.list_call_get_all_results(
            compute.list_instances, compartment_id, display_name=DISPLAY_NAME).data:
        if inst.lifecycle_state not in ("TERMINATED", "TERMINATING"):
            return inst
    return None


def public_ip(compute, net, compartment_id, instance_id):
    for att in compute.list_vnic_attachments(compartment_id, instance_id=instance_id).data:
        vnic = net.get_vnic(att.vnic_id).data
        if vnic.public_ip:
            return vnic.public_ip
    return None


def main():
    if not os.path.exists(SSH_PUBLIC_KEY):
        sys.exit(f"SSH public key not found at {SSH_PUBLIC_KEY}. Run:  ssh-keygen -t ed25519")
    with open(SSH_PUBLIC_KEY, encoding="utf-8") as f:
        ssh_key = f.read().strip()

    config = oci.config.from_file(profile_name=OCI_PROFILE)
    oci.config.validate_config(config)
    compartment_id = COMPARTMENT_ID or config["tenancy"]

    identity = oci.identity.IdentityClient(config)
    compute = oci.core.ComputeClient(config)
    net = oci.core.VirtualNetworkClient(config)

    found = existing_instance(compute, compartment_id)
    if found:
        sys.exit(f"An instance named '{DISPLAY_NAME}' already exists ({found.lifecycle_state}). Nothing to do.")

    ads = [ad.name for ad in identity.list_availability_domains(compartment_id).data]
    subnet_id = SUBNET_ID or find_or_create_subnet(net, compartment_id)
    image_id = IMAGE_ID or find_image(compute, compartment_id)

    log(f"Region {config['region']}, ADs: {', '.join(ads)}")
    sizes_text = " then ".join(f"{c} OCPU / {g} GB" for c, g in SIZES)
    log(f"Trying {SHAPE}, taking turns: {sizes_text}, every {RETRY_SECONDS}s. Ctrl+C to stop.")

    attempt = 0
    rounds = 0
    wait = RETRY_SECONDS
    while True:
        ocpus, memory_gb = SIZES[rounds % len(SIZES)]
        size = f"{ocpus} OCPU / {memory_gb} GB"
        rounds += 1
        for ad in ads:
            attempt += 1
            details = oci.core.models.LaunchInstanceDetails(
                compartment_id=compartment_id,
                availability_domain=ad,
                display_name=DISPLAY_NAME,
                shape=SHAPE,
                shape_config=oci.core.models.LaunchInstanceShapeConfigDetails(
                    ocpus=ocpus, memory_in_gbs=memory_gb),
                source_details=oci.core.models.InstanceSourceViaImageDetails(
                    image_id=image_id, boot_volume_size_in_gbs=BOOT_VOLUME_GB),
                create_vnic_details=oci.core.models.CreateVnicDetails(
                    subnet_id=subnet_id, assign_public_ip=True),
                metadata={"ssh_authorized_keys": ssh_key},
            )
            try:
                inst = compute.launch_instance(details).data
            except oci.exceptions.ServiceError as e:
                text = f"{e.code}: {e.message}"
                if e.status == 500 or "capacity" in str(e.message).lower():
                    log(f"#{attempt} {ad} {size}: out of capacity")
                    # Keep the current pace: going back to RETRY_SECONDS after Oracle said
                    # "too many requests" only makes it say that again on the next try.
                    continue
                if e.status == 429:
                    wait = min(wait * 2, 600)
                    log(f"#{attempt} {ad} {size}: too many requests, slowing down to {wait}s")
                    break
                if e.code == "LimitExceeded":
                    sys.exit(f"Limit exceeded ({text}). You may already use your free A1 quota, "
                             f"or lower the sizes in SIZES.")
                log(f"#{attempt} {ad}: unexpected error {e.status} {text}")
                if e.status in (400, 401, 403, 404):
                    sys.exit("Stopping: this error won't fix itself by retrying.")
                continue
            except Exception as e:  # network hiccups etc.
                log(f"#{attempt} {ad}: {type(e).__name__}: {e}")
                continue

            log(f"SUCCESS in {ad} ({size})! Instance {inst.id} is provisioning ...")
            try:
                oci.wait_until(compute, compute.get_instance(inst.id), "lifecycle_state",
                               "RUNNING", max_wait_seconds=900)
                ip = public_ip(compute, net, compartment_id, inst.id)
            except Exception as e:
                ip = None
                log(f"Created, but could not confirm RUNNING yet: {e}")
            msg = (f"Oracle A1 server created!\nName: {DISPLAY_NAME}\nSize: {size}\nAD: {ad}\n"
                   f"Public IP: {ip or 'see console'}\nSSH: ssh ubuntu@{ip or '<ip>'}")
            log(msg.replace("\n", " | "))
            notify("Oracle server ready", msg)
            return

        time.sleep(wait)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        log("Stopped by user.")
