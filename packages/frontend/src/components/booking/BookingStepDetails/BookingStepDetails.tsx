import {
  Box,
  Button as MuiButton,
  ButtonGroup,
  FormControl,
  FormHelperText,
  Grid,
  InputLabel,
  MenuItem,
  Select,
  TextField,
  Typography,
} from "@mui/material";
import PhoneAndroidIcon from "@mui/icons-material/PhoneAndroid";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import * as yup from "yup";

import countryDialCodes from "../../../assets/data/countryDialCodes.json";
import Button from "../../common/Button";

type BookingStepDetailsProps = {
  className?: string;
  onBack?: () => void;
  onComplete?: (output: BookingDetailsFormValues) => void;
};

type CountryDialCode = {
  country: string;
  iso2: string;
  dialCode: string;
};

export type BookingDetailsFormValues = {
  fullName: string;
  contactType: "phone" | "username";
  dialCode: string;
  phone: string;
  username: string;
  notes: string;
  isFirstTime: boolean | null;
};

export default function BookingStepDetails({
  className,
  onBack,
  onComplete,
}: BookingStepDetailsProps) {
  const { t } = useTranslation();
  const dialCodes = countryDialCodes as CountryDialCode[];

  const validationSchema = useMemo(
    () =>
      yup.object({
        fullName: yup
          .string()
          .trim()
          .required(t("booking.details.validation.fullNameRequired")),
        contactType: yup.string().oneOf(["phone", "username"]).required(),
        dialCode: yup.string().when("contactType", {
          is: "phone", then: (schema) => schema.trim().required(t("booking.details.validation.dialCodeRequired")),
        }),
        phone: yup.string().when("contactType", {
          is: "phone", then: (schema) => schema.trim().matches(/^\d+$/, t("booking.details.validation.phoneDigitsOnly")).required(t("booking.details.validation.phoneRequired")),
        }),
        username: yup.string().when("contactType", {
          is: "username", then: (schema) => schema.trim().required(t("booking.details.validation.usernameRequired")).matches(/^@?(?=.*[a-zA-Z])[a-zA-Z0-9._]{1,64}$/, t("booking.details.validation.usernameInvalid")),
        }),
        notes: yup.string().trim().notRequired(),
        isFirstTime: yup
          .boolean()
          .nullable()
          .required(t("booking.details.validation.firstTimeRequired")),
      }),
    [t]
  );

  const [values, setValues] = useState<BookingDetailsFormValues>({
    fullName: "",
    contactType: "phone",
    username: "",
    dialCode: "+57",
    phone: "",
    notes: "",
    isFirstTime: null,
  });

  const [touched, setTouched] = useState<
    Partial<Record<keyof BookingDetailsFormValues, boolean>>
  >({});
  const [errors, setErrors] = useState<
    Partial<Record<keyof BookingDetailsFormValues, string>>
  >({});

  const validateField = async (field: keyof BookingDetailsFormValues) => {
    try {
      await validationSchema.validateAt(field, values);
      setErrors((prev) => {
        if (!prev[field]) return prev;
        const next = { ...prev };
        delete next[field];
        return next;
      });
    } catch (error) {
      if (error instanceof yup.ValidationError) {
        setErrors((prev) => ({ ...prev, [field]: error.message }));
      }
    }
  };

  const validateForm = async () => {
    try {
      await validationSchema.validate(values, { abortEarly: false });
      setErrors({});
      return true;
    } catch (error) {
      if (error instanceof yup.ValidationError) {
        const nextErrors: Partial<
          Record<keyof BookingDetailsFormValues, string>
        > = {};
        for (const issue of error.inner) {
          const path = issue.path as keyof BookingDetailsFormValues | undefined;
          if (path && !nextErrors[path]) nextErrors[path] = issue.message;
        }
        setErrors(nextErrors);
      }
      return false;
    }
  };

  const fieldSx = {
    "& .MuiOutlinedInput-root": {
      borderRadius: "12px",
      background: "rgba(255,255,255,0.04)",
      color: "#fff",
    },
    "& .MuiOutlinedInput-notchedOutline": {
      borderColor: "rgba(255,255,255,0.12)",
    },
    "&:hover .MuiOutlinedInput-notchedOutline": {
      borderColor: "rgba(255,255,255,0.22)",
    },
  } as const;

  const labelSx = { color: "rgba(255,255,255,0.85)" } as const;

  return (
    <section className={className}>
      <header className="booking-step__header">
        <h2 className="booking-step__title">
          2. {t("booking.steps.details.title")}
        </h2>
        <p className="booking-step__subtitle">
          {t("booking.details.subtitle")}
        </p>
      </header>

      <div className="booking-step__content">
        <Box
          component="form"
          id="booking-step-details-form"
          onSubmit={async (event) => {
            event.preventDefault();
            setTouched({
              fullName: true,
              dialCode: true,
              phone: true,
              username: true,
              notes: true,
              isFirstTime: true,
            });
            const isValid = await validateForm();
            if (isValid) onComplete?.(values);
          }}
          noValidate
        >
          <Grid container spacing={2}>
            <Grid item xs={12} md={6}>
              <TextField
                label={t("booking.details.fullName.label")}
                placeholder={t("booking.details.fullName.placeholder")}
                fullWidth
                variant="outlined"
                value={values.fullName}
                onChange={(event) => {
                  const fullName = event.target.value;
                  setValues((prev) => ({ ...prev, fullName }));
                }}
                onBlur={() => {
                  setTouched((prev) => ({ ...prev, fullName: true }));
                  void validateField("fullName");
                }}
                error={Boolean(touched.fullName && errors.fullName)}
                helperText={touched.fullName ? errors.fullName : undefined}
                InputLabelProps={{ sx: labelSx }}
                sx={fieldSx}
              />
            </Grid>
            <Grid item xs={12} md={6}>
              <Typography variant="subtitle2" sx={{ mb: 1, color: "rgba(255,255,255,0.9)" }}>{t("booking.details.contact.title")}</Typography>
              <Box role="group" aria-label={t("booking.details.contact.title")} sx={{ display: "flex", gap: 1, mb: 1.5, flexWrap: "wrap" }}>
                {(["phone", "username"] as const).map((type) => (
                  <MuiButton key={type} type="button" aria-pressed={values.contactType === type}
                    onClick={() => { setValues(prev => ({ ...prev, contactType: type })); setErrors({}); setTouched(prev => ({ ...prev, phone: false, username: false, dialCode: false })); }}
                    variant="outlined" sx={{ borderRadius: "999px", textTransform: "none", color: "#fff", borderColor: values.contactType === type ? "#cbabff" : "rgba(255,255,255,0.2)", background: values.contactType === type ? "rgba(203,171,255,0.18)" : "transparent", fontWeight: 700 }}>
                    {type === "phone" ? <PhoneAndroidIcon fontSize="small" sx={{ mr: 0.5 }} /> : "@ "}{t(`booking.details.contact.${type}`)}
                  </MuiButton>
                ))}
              </Box>
              {values.contactType === "phone" ? (
              <Box
                className="booking-form__phone"
                aria-label={t("booking.details.phone.aria")}
              >
                <FormControl
                  fullWidth
                  variant="outlined"
                  sx={fieldSx}
                  error={Boolean(touched.dialCode && errors.dialCode)}
                >
                  <InputLabel id="booking-dial-code-label" sx={labelSx}>
                    {t("booking.details.phone.dialCodeLabel")}
                  </InputLabel>
                  <Select
                    labelId="booking-dial-code-label"
                    id="booking-dial-code"
                    label={t("booking.details.phone.dialCodeLabel")}
                    value={values.dialCode}
                    onChange={(event) => {
                      const dialCode = String(event.target.value);
                      setValues((prev) => ({ ...prev, dialCode }));
                    }}
                    onBlur={() => {
                      setTouched((prev) => ({ ...prev, dialCode: true }));
                      void validateField("dialCode");
                    }}
                    className="booking-form__phone-code"
                    MenuProps={{
                      PaperProps: {
                        sx: {
                          background:
                            "linear-gradient(135deg, rgba(17,10,38,0.98), rgba(19,9,44,0.92))",
                          border: "1px solid rgba(203,171,255,0.22)",
                          color: "#fff",
                        },
                      },
                    }}
                  >
                    {dialCodes.map((item) => (
                      <MenuItem
                        key={`${item.iso2}-${item.dialCode}`}
                        value={item.dialCode}
                      >
                        {item.iso2} {item.dialCode}
                      </MenuItem>
                    ))}
                  </Select>
                  {touched.dialCode && errors.dialCode && (
                    <FormHelperText>{errors.dialCode}</FormHelperText>
                  )}
                </FormControl>

                <TextField
                  label={t("booking.details.phone.numberLabel")}
                  type="tel"
                  fullWidth
                  variant="outlined"
                  value={values.phone}
                  onChange={(event) => {
                    const phone = event.target.value.replace(/[^\d]/g, "");
                    setValues((prev) => ({ ...prev, phone }));
                  }}
                  onBlur={() => {
                    setTouched((prev) => ({ ...prev, phone: true }));
                    void validateField("phone");
                  }}
                  error={Boolean(touched.phone && errors.phone)}
                  helperText={touched.phone ? errors.phone : undefined}
                  inputProps={{ inputMode: "numeric", pattern: "[0-9]*" }}
                  className="booking-form__phone-number"
                  InputLabelProps={{ sx: labelSx }}
                  sx={fieldSx}
                />
              </Box>

              ) : (
                <TextField label={t("booking.details.contact.usernameLabel")} placeholder="@usuario" fullWidth variant="outlined" value={values.username}
                  onChange={(event) => setValues(prev => ({ ...prev, username: event.target.value }))}
                  onBlur={() => { setTouched(prev => ({ ...prev, username: true })); void validateField("username"); }}
                  error={Boolean(touched.username && errors.username)} helperText={touched.username ? errors.username : undefined} InputLabelProps={{ sx: labelSx }} sx={fieldSx} />
              )}
              <Typography variant="caption">{values.contactType === "phone" ? t("booking.details.phone.helper") : t("booking.details.contact.usernameHelper")}</Typography>
            </Grid>

            <Grid item xs={12} md={6}>
              <FormControl
                error={Boolean(touched.isFirstTime && errors.isFirstTime)}
                fullWidth
              >
                <Box
                  sx={{
                    display: "flex",
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 2,
                  }}
                >
                  <p
                    className="booking-form__hint"
                    style={{ margin: 0, maxWidth: "50%" }}
                  >
                    {t("booking.details.firstTime.question")}
                  </p>

                  <ButtonGroup
                    variant="outlined"
                    aria-label={t("booking.details.firstTime.aria")}
                    sx={{
                      gap: 1,
                      "& .MuiButton-root": {
                        borderColor: "rgba(255,255,255,0.18)",
                        color: "rgba(255,255,255,0.9)",
                        textTransform: "none",
                        fontWeight: 700,
                        borderRadius: "12px",
                        padding: "0.55rem 1.1rem",
                        background: "rgba(255,255,255,0.03)",
                      },
                      "& .MuiButton-root:hover": {
                        borderColor: "rgba(255,255,255,0.28)",
                        background: "rgba(255,255,255,0.06)",
                      },
                    }}
                  >
                    <MuiButton
                      type="button"
                      variant={
                        values.isFirstTime === true ? "contained" : "outlined"
                      }
                      onClick={() => {
                        setValues((prev) => ({ ...prev, isFirstTime: true }));
                        setTouched((prev) => ({ ...prev, isFirstTime: true }));
                      }}
                      sx={{
                        background:
                          values.isFirstTime === true
                            ? "linear-gradient(135deg, #efbb3d, #cbabff) !important"
                            : undefined,
                      }}
                    >
                      {t("booking.details.firstTime.yes")}
                    </MuiButton>
                    <MuiButton
                      type="button"
                      variant={
                        values.isFirstTime === false ? "contained" : "outlined"
                      }
                      onClick={() => {
                        setValues((prev) => ({ ...prev, isFirstTime: false }));
                        setTouched((prev) => ({ ...prev, isFirstTime: true }));
                      }}
                      sx={{
                        background:
                          values.isFirstTime === false
                            ? "linear-gradient(135deg, #efbb3d, #cbabff) !important"
                            : undefined,
                      }}
                    >
                      {t("booking.details.firstTime.no")}
                    </MuiButton>
                  </ButtonGroup>
                </Box>

                {touched.isFirstTime && errors.isFirstTime && (
                  <FormHelperText>{errors.isFirstTime}</FormHelperText>
                )}
              </FormControl>
            </Grid>
          </Grid>
        </Box>
        <Box>
          <Typography variant="h5" mb={1}>
            {t("booking.details.notes.title")}
          </Typography>
          <TextField
            placeholder={t("booking.details.notes.placeholder")}
            fullWidth
            multiline
            minRows={2}
            value={values.notes}
            onChange={(event) => {
              const notes = event.target.value;
              setValues((prev) => ({ ...prev, notes }));
            }}
            onBlur={() => {
              setTouched((prev) => ({ ...prev, notes: true }));
              void validateField("notes");
            }}
            error={Boolean(touched.notes && errors.notes)}
            helperText={touched.notes ? errors.notes : undefined}
            InputLabelProps={{ sx: labelSx }}
            sx={fieldSx}
          />
        </Box>
        <p>
          {t("booking.details.dataPolicy.prefix")}{" "}
          <a
            className="booking-form__link"
            href="https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=49981"
            target="_blank"
            rel="noreferrer"
          >
            {t("booking.details.dataPolicy.linkLabel")}
          </a>{" "}
          {t("booking.details.dataPolicy.suffix")}
        </p>
      </div>

      <footer className="booking-step__footer booking-step__footer--split">
        <Button
          type="button"
          onClick={onBack}
          disabled={!onBack}
          variant="neutral"
        >
          {t("booking.actions.back")}
        </Button>
        <Button
          type="submit"
          form="booking-step-details-form"
        >
          {t("booking.actions.continue")}
        </Button>
      </footer>
    </section>
  );
}
