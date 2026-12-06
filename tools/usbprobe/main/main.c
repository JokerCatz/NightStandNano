/* SPDX-License-Identifier: LGPL-2.1-or-later
 * USB host probe for the NightStand Nano board: what does the USB-C data port see? Prints every device event (hub or device behind it),
 * the descriptors, and a heartbeat. Nothing else. Flash at 0x10000 over the player, flash the player back afterwards. */
#include <stdio.h>
#include <string.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_log.h"
#include "usb/usb_host.h"

static const char *TAG = "probe";
static usb_host_client_handle_t s_cli;
static int s_devs;

static const char *speed(usb_speed_t s) { return s == USB_SPEED_LOW ? "low" : s == USB_SPEED_FULL ? "full" : s == USB_SPEED_HIGH ? "high" : "?"; }

static void dump(uint8_t addr)
{
    usb_device_handle_t d;
    if (usb_host_device_open(s_cli, addr, &d) != ESP_OK) { ESP_LOGW(TAG, "cannot open address %u", addr); return; }
    usb_device_info_t i;
    if (usb_host_device_info(d, &i) == ESP_OK)
        ESP_LOGI(TAG, "device addr %u speed %s config %u, parent %p, ports %u", addr, speed(i.speed), i.bConfigurationValue, (void *)i.parent.dev_hdl, i.parent.port_num);
    const usb_device_desc_t *dd;
    if (usb_host_get_device_descriptor(d, &dd) == ESP_OK)
        ESP_LOGI(TAG, "  VID %04x PID %04x class %02x sub %02x proto %02x, USB %x.%02x, %u configuration(s)",
                 dd->idVendor, dd->idProduct, dd->bDeviceClass, dd->bDeviceSubClass, dd->bDeviceProtocol, dd->bcdUSB >> 8, dd->bcdUSB & 0xff, dd->bNumConfigurations);
    const usb_config_desc_t *cd;
    if (usb_host_get_active_config_descriptor(d, &cd) == ESP_OK) {
        int off = 0; const usb_standard_desc_t *p = (const usb_standard_desc_t *)cd;
        const usb_intf_desc_t *itf;
        for (int n = 0;; n++) {
            itf = usb_parse_interface_descriptor(cd, n, 0, &off);
            if (!itf) break;
            ESP_LOGI(TAG, "  interface %u: class %02x sub %02x proto %02x, %u endpoint(s)", itf->bInterfaceNumber, itf->bInterfaceClass, itf->bInterfaceSubClass, itf->bInterfaceProtocol, itf->bNumEndpoints);
        }
        (void)p;
    }
    if (i.str_desc_manufacturer) { char b[64]; int k = 0; for (int c = 0; c < (i.str_desc_manufacturer->bLength - 2) / 2 && k < 62; c++) b[k++] = (char)i.str_desc_manufacturer->wData[c]; b[k] = 0; ESP_LOGI(TAG, "  manufacturer: %s", b); }
    if (i.str_desc_product) { char b[64]; int k = 0; for (int c = 0; c < (i.str_desc_product->bLength - 2) / 2 && k < 62; c++) b[k++] = (char)i.str_desc_product->wData[c]; b[k] = 0; ESP_LOGI(TAG, "  product: %s", b); }
    usb_host_device_close(s_cli, d);
}

static void cli_cb(const usb_host_client_event_msg_t *m, void *arg)
{
    if (m->event == USB_HOST_CLIENT_EVENT_NEW_DEV) { s_devs++; ESP_LOGI(TAG, "NEW DEVICE (address %u), %d present", m->new_dev.address, s_devs); dump(m->new_dev.address); }
    else { if (s_devs > 0) s_devs--; ESP_LOGI(TAG, "DEVICE GONE, %d present", s_devs); }
}

static void lib_task(void *a)
{
    for (;;) {
        uint32_t f = 0;
        usb_host_lib_handle_events(portMAX_DELAY, &f);
        if (f) ESP_LOGI(TAG, "lib flags 0x%x%s%s", (unsigned)f, f & USB_HOST_LIB_EVENT_FLAGS_NO_CLIENTS ? " no-clients" : "", f & USB_HOST_LIB_EVENT_FLAGS_ALL_FREE ? " all-free" : "");
    }
}

void app_main(void)
{
    ESP_LOGI(TAG, "USB host probe: installing the host library");
    const usb_host_config_t hc = { .intr_flags = ESP_INTR_FLAG_LEVEL1 };
    esp_err_t e = usb_host_install(&hc);
    ESP_LOGI(TAG, "usb_host_install: %s", esp_err_to_name(e));
    if (e != ESP_OK) return;
    const usb_host_client_config_t cc = { .is_synchronous = false, .max_num_event_msg = 5, .async = { .client_event_callback = cli_cb } };
    e = usb_host_client_register(&cc, &s_cli);
    ESP_LOGI(TAG, "client_register: %s", esp_err_to_name(e));
    xTaskCreate(lib_task, "usb_lib", 4096, NULL, 10, NULL);
    int t = 0;
    for (;;) {
        usb_host_client_handle_events(s_cli, pdMS_TO_TICKS(1000));
        if (++t % 10 == 0) ESP_LOGI(TAG, "alive %d s, %d device(s) present", t, s_devs);
    }
}
